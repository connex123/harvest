import { PDFDocument, PDFFont, StandardFonts, degrees, rgb } from 'pdf-lib';
import { formatCurrencyAmount, round2 } from '@/lib/tax/lotEngine';
import {
  AccountingMethod,
  DisposalEvent,
  TaxCalculationResult,
} from '@/lib/tax/types';

// Form 8949 is a U.S. form: amounts are always exported in USD, whatever the display currency.
export const FORM_8949_HEADERS = [
  'Part',
  '(a) Description of Property',
  '(b) Date Acquired',
  '(c) Date Sold or Disposed Of',
  '(d) Proceeds (USD)',
  '(e) Cost or Other Basis (USD)',
  '(h) Gain or (Loss) (USD)',
  'Term',
  'Notes',
  'CoinGecko Pricing Reference',
] as const;

export function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** MM/DD/YYYY, as used on IRS Form 8949. */
export function formatIrsDate(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  const d = new Date(parsed);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${mm}/${dd}/${d.getUTCFullYear()}`;
}

export function formatIsoDateOnly(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso.slice(0, 10);
  return new Date(parsed).toISOString().slice(0, 10);
}

export function generateForm8949Csv(
  disposals: DisposalEvent[],
  options: { sample?: boolean } = {}
): string {
  const rows: string[] = [FORM_8949_HEADERS.map(escapeCsvCell).join(',')];

  // Part I (short-term) rows first, then Part II (long-term), each in date order.
  const ordered = disposals.slice().sort((a, b) => {
    const pa = a.holdingPeriod === 'LONG_TERM' ? 1 : 0;
    const pb = b.holdingPeriod === 'LONG_TERM' ? 1 : 0;
    if (pa !== pb) return pa - pb;
    return Date.parse(a.disposedAtUtc) - Date.parse(b.disposedAtUtc);
  });

  for (const d of ordered) {
    const qtyLabel =
      d.quantity >= 1
        ? d.quantity.toLocaleString('en-US', { maximumFractionDigits: 6 })
        : d.quantity.toPrecision(6);
    const desc = `${options.sample ? '[SAMPLE DATA] ' : ''}${qtyLabel} ${d.assetSymbol} (${d.chain.toUpperCase()})`;
    const proceeds = round2(d.proceedsUsd);
    const costBasis = round2(d.costBasisUsd);
    // Column (h) must equal (d) - (e) as printed
    const gainLoss = round2(proceeds - costBasis);
    const isLong = d.holdingPeriod === 'LONG_TERM';
    const notes = d.missingBasisWarning
      ? 'Cost basis needs review (no matching purchase found, or tokens arrived by transfer)'
      : '';

    rows.push(
      [
        isLong ? 'II (Long-Term)' : 'I (Short-Term)',
        desc,
        d.missingBasisWarning && d.acquiredAtUtc === d.disposedAtUtc ? 'VARIOUS' : formatIrsDate(d.acquiredAtUtc),
        formatIrsDate(d.disposedAtUtc),
        proceeds.toFixed(2),
        costBasis.toFixed(2),
        gainLoss.toFixed(2),
        isLong ? 'Long-Term' : 'Short-Term',
        notes,
        `${d.cgSourceEndpoint} @ ${d.cgCandleTimestamp}`,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return rows.join('\r\n');
}

/** Replace characters the standard PDF fonts (WinAnsi) can't encode, e.g. CJK or emoji symbols. */
export function makePdfSafe(font: PDFFont): (text: string) => string {
  const cache = new Map<string, boolean>();
  return (text: string) => {
    let out = '';
    for (const ch of String(text ?? '')) {
      let ok = cache.get(ch);
      if (ok === undefined) {
        try {
          font.encodeText(ch);
          ok = true;
        } catch {
          ok = false;
        }
        cache.set(ch, ok);
      }
      out += ok ? ch : '?';
    }
    return out;
  };
}

export interface CapitalGainsPdfMeta {
  solanaAddress: string;
  evmAddress?: string | null;
  evmNetwork?: string | null;
  generatedAtUtc?: string;
  /** True for the interactive demo: watermark every page. */
  sample?: boolean;
}

export async function generateCapitalGainsPdf(
  result: TaxCalculationResult,
  method: AccountingMethod,
  meta: CapitalGainsPdfMeta
): Promise<Uint8Array> {
  const summary = result.methods[method];
  const currency = result.currency;
  const generatedAt = meta.generatedAtUtc ?? new Date().toISOString();

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`Harvest 2026 Capital Gains Report (${method})`);
  pdfDoc.setCreator('Harvest — Multi-Chain Tax & Solana Tax-Loss Harvesting');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const safe = makePdfSafe(fontBold);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;

  const dark = rgb(0.06, 0.09, 0.16);
  const muted = rgb(0.39, 0.45, 0.55);
  const border = rgb(0.89, 0.91, 0.94);
  const green = rgb(0.06, 0.63, 0.45);
  const teal = rgb(0.01, 0.52, 0.78);
  const surface = rgb(0.98, 0.98, 0.99);

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  // Header Banner
  page.drawText('HARVEST · 2026 CAPITAL GAINS SUMMARY', {
    x: margin,
    y,
    size: 16,
    font: fontBold,
    color: dark,
  });
  page.drawText('Data provided by CoinGecko API', {
    x: pageWidth - margin - 165,
    y: y + 2,
    size: 9,
    font: fontBold,
    color: teal,
  });
  y -= 18;

  page.drawText(
    `Method: ${method}   |   Home Currency: ${currency}   |   Generated: ${generatedAt}`,
    { x: margin, y, size: 9, font: fontRegular, color: muted }
  );
  y -= 14;

  const walletLine = meta.evmAddress
    ? `Solana: ${meta.solanaAddress}   |   EVM (${(meta.evmNetwork ?? 'base').toUpperCase()}): ${meta.evmAddress}`
    : `Solana Wallet: ${meta.solanaAddress}`;
  page.drawText(safe(walletLine).slice(0, 105), {
    x: margin,
    y,
    size: 8.5,
    font: fontRegular,
    color: muted,
  });
  y -= 16;

  // Executive KPI Box
  const boxHeight = 86;
  page.drawRectangle({
    x: margin,
    y: y - boxHeight,
    width: contentWidth,
    height: boxHeight,
    color: surface,
    borderColor: border,
    borderWidth: 1,
  });

  const kpis = [
    ['Total Proceeds', formatCurrencyAmount(summary.totalProceedsFiat, currency)],
    ['Total Cost Basis', formatCurrencyAmount(summary.totalCostBasisFiat, currency)],
    ['Short-Term Net', formatCurrencyAmount(summary.shortTermGainFiat, currency)],
    ['Long-Term Net', formatCurrencyAmount(summary.longTermGainFiat, currency)],
    ['Net Realized Gain/Loss', formatCurrencyAmount(summary.netGainLossFiat, currency)],
    [`Est. Tax (${Math.round(result.taxRate * 100)}%)`, formatCurrencyAmount(summary.estimatedTaxFiat, currency)],
  ];

  kpis.forEach(([label, val], idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const kx = margin + 14 + col * 175;
    const ky = y - 20 - row * 38;
    page.drawText(label, { x: kx, y: ky, size: 8, font: fontRegular, color: muted });
    page.drawText(safe(val), {
      x: kx,
      y: ky - 14,
      size: 11,
      font: fontBold,
      color: idx === 4 && summary.netGainLossFiat < 0 ? teal : dark,
    });
  });
  y -= boxHeight + 16;

  // Method Comparison Callout
  // Wrap the method explanation instead of cutting it off mid-sentence
  const methodWords = safe(`Method Optimization: ${result.savingsExplanation}`).split(' ');
  const methodLines: string[] = [];
  let currentLine = '';
  for (const word of methodWords) {
    const candidate = currentLine ? `${currentLine} ${word}` : word;
    if (fontBold.widthOfTextAtSize(candidate, 9) > contentWidth && currentLine) {
      methodLines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = candidate;
    }
  }
  if (currentLine) methodLines.push(currentLine);
  for (const line of methodLines.slice(0, 3)) {
    page.drawText(line, { x: margin, y, size: 9, font: fontBold, color: green });
    y -= 12;
  }
  y -= 8;

  // Disposal Schedule Header
  const drawTableHeader = () => {
    page.drawRectangle({
      x: margin,
      y: y - 18,
      width: contentWidth,
      height: 18,
      color: rgb(0.95, 0.96, 0.98),
      borderColor: border,
      borderWidth: 0.8,
    });
    const cols = [
      ['Asset / Chain', margin + 6],
      ['Acquired', margin + 96],
      ['Disposed', margin + 158],
      ['Proceeds', margin + 220],
      ['Cost Basis', margin + 286],
      ['Gain/(Loss)', margin + 356],
      ['Term / CG Candle UTC', margin + 422],
    ] as const;

    for (const [text, x] of cols) {
      page.drawText(text, { x, y: y - 12, size: 7.5, font: fontBold, color: dark });
    }
    y -= 22;
  };

  drawTableHeader();

  const MAX_PDF_ROWS = 1000;
  const maxRows = Math.min(summary.disposals.length, MAX_PDF_ROWS);
  for (let i = 0; i < maxRows; i += 1) {
    if (y < margin + 64) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
      page.drawText('HARVEST · DISPOSAL SCHEDULE (CONTINUED)', {
        x: margin,
        y,
        size: 10,
        font: fontBold,
        color: muted,
      });
      y -= 18;
      drawTableHeader();
    }

    const d = summary.disposals[i];
    const rowCols = [
      [`${d.missingBasisWarning ? '* ' : ''}${d.assetSymbol.slice(0, 12)} (${d.chain.slice(0, 3).toUpperCase()})`, margin + 6],
      [formatIsoDateOnly(d.acquiredAtUtc), margin + 96],
      [formatIsoDateOnly(d.disposedAtUtc), margin + 158],
      [round2(d.proceedsFiat).toFixed(2), margin + 220],
      [round2(d.costBasisFiat).toFixed(2), margin + 286],
      [(round2(d.proceedsFiat) - round2(d.costBasisFiat)).toFixed(2), margin + 356],
      [
        `${d.holdingPeriod === 'LONG_TERM' ? 'LT' : 'ST'} · ${d.cgCandleTimestamp.slice(0, 16)}Z`,
        margin + 422,
      ],
    ] as const;

    for (const [text, x] of rowCols) {
      page.drawText(safe(text), { x, y: y - 9, size: 7.2, font: fontRegular, color: dark });
    }
    page.drawLine({
      start: { x: margin, y: y - 13 },
      end: { x: pageWidth - margin, y: y - 13 },
      thickness: 0.4,
      color: border,
    });
    y -= 15;
  }

  if (summary.disposals.length > maxRows) {
    page.drawText(
      `${summary.disposals.length - maxRows} more disposal rows are not shown here; totals above include them. See the Form 8949 CSV for every row.`,
      { x: margin + 6, y: y - 12, size: 8, font: fontBold, color: muted }
    );
    y -= 24;
  }

  if (summary.disposals.some((d) => d.missingBasisWarning)) {
    if (y < margin + 64) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
    page.drawText(
      '* Cost basis needs review: no matching purchase was found in the synced history ($0 assumed), or the tokens arrived by transfer.',
      { x: margin + 6, y: y - 12, size: 7.2, font: fontRegular, color: muted }
    );
    y -= 20;
  }

  if (summary.disposals.length === 0) {
    page.drawText('No realized disposals recorded for the selected wallet history.', {
      x: margin + 6,
      y: y - 12,
      size: 8.5,
      font: fontRegular,
      color: muted,
    });
    y -= 24;
  }

  // Footnote & Official CoinGecko Attribution
  const footerY = margin + 14;
  page.drawLine({
    start: { x: margin, y: footerY + 20 },
    end: { x: pageWidth - margin, y: footerY + 20 },
    thickness: 0.6,
    color: border,
  });
  page.drawText(
    'Data provided by CoinGecko API (https://www.coingecko.com/en/api). On-chain DEX pool data by GeckoTerminal.',
    { x: margin, y: footerY + 8, size: 7.5, font: fontBold, color: teal }
  );
  page.drawText(
    'Harvest-computed accounting estimates using deterministic FIFO/LIFO/HIFO lots. Informational only — not licensed CPA advice.',
    { x: margin, y: footerY - 4, size: 7.2, font: fontRegular, color: muted }
  );

  if (meta.sample) {
    for (const p of pdfDoc.getPages()) {
      p.drawText('SAMPLE DATA - NOT A REAL WALLET', {
        x: 80,
        y: 200,
        size: 26,
        font: fontBold,
        color: rgb(0.9, 0.3, 0.3),
        opacity: 0.18,
        rotate: degrees(35),
      });
    }
  }

  return pdfDoc.save();
}
