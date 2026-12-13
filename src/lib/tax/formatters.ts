import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { formatCurrencyAmount, round2 } from '@/lib/tax/lotEngine';
import {
  AccountingMethod,
  DisposalEvent,
  SupportedCurrency,
  TaxCalculationResult,
} from '@/lib/tax/types';

export const FORM_8949_HEADERS = [
  'Description of Property',
  'Date Acquired',
  'Date Sold',
  'Proceeds',
  'Cost or Other Basis',
  'Gain or (Loss)',
  'Term',
  'CoinGecko Pricing Reference',
] as const;

export function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatIsoDateOnly(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso.slice(0, 10);
  return new Date(parsed).toISOString().slice(0, 10);
}

export function generateForm8949Csv(
  disposals: DisposalEvent[],
  currency: SupportedCurrency = 'USD'
): string {
  const rows: string[] = [FORM_8949_HEADERS.map(escapeCsvCell).join(',')];

  for (const d of disposals) {
    const qtyLabel =
      d.quantity >= 1
        ? d.quantity.toLocaleString('en-US', { maximumFractionDigits: 6 })
        : d.quantity.toPrecision(6);
    const desc = `${qtyLabel} ${d.assetSymbol} (${d.chain.toUpperCase()})`;
    const dateAcquired = formatIsoDateOnly(d.acquiredAtUtc);
    const dateSold = formatIsoDateOnly(d.disposedAtUtc);
    const proceeds = round2(d.proceedsFiat).toFixed(2);
    const costBasis = round2(d.costBasisFiat).toFixed(2);
    const gainLoss = round2(d.gainLossFiat).toFixed(2);
    const term = d.holdingPeriod === 'LONG_TERM' ? 'Long-Term' : 'Short-Term';
    const cgRef = `${d.cgSourceEndpoint} @ ${d.cgCandleTimestamp} [${currency}]${
      d.missingBasisWarning ? ' (missing prior basis note)' : ''
    }`;

    rows.push(
      [desc, dateAcquired, dateSold, proceeds, costBasis, gainLoss, term, cgRef]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return rows.join('\r\n');
}

export interface CapitalGainsPdfMeta {
  solanaAddress: string;
  evmAddress?: string | null;
  evmNetwork?: string | null;
  generatedAtUtc?: string;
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
  page.drawText(walletLine.slice(0, 105), {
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
    page.drawText(val, {
      x: kx,
      y: ky - 14,
      size: 11,
      font: fontBold,
      color: idx === 4 && summary.netGainLossFiat < 0 ? teal : dark,
    });
  });
  y -= boxHeight + 16;

  // Method Comparison Callout
  page.drawText(`Method Optimization: ${result.savingsExplanation}`.slice(0, 102), {
    x: margin,
    y,
    size: 9,
    font: fontBold,
    color: green,
  });
  y -= 20;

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

  const maxRows = Math.min(summary.disposals.length, 160);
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
      [`${d.assetSymbol} (${d.chain.slice(0, 3).toUpperCase()})`, margin + 6],
      [formatIsoDateOnly(d.acquiredAtUtc), margin + 96],
      [formatIsoDateOnly(d.disposedAtUtc), margin + 158],
      [round2(d.proceedsFiat).toFixed(2), margin + 220],
      [round2(d.costBasisFiat).toFixed(2), margin + 286],
      [round2(d.gainLossFiat).toFixed(2), margin + 356],
      [
        `${d.holdingPeriod === 'LONG_TERM' ? 'LT' : 'ST'} · ${d.cgCandleTimestamp.slice(0, 16)}Z`,
        margin + 422,
      ],
    ] as const;

    for (const [text, x] of rowCols) {
      page.drawText(text, { x, y: y - 9, size: 7.2, font: fontRegular, color: dark });
    }
    page.drawLine({
      start: { x: margin, y: y - 13 },
      end: { x: pageWidth - margin, y: y - 13 },
      thickness: 0.4,
      color: border,
    });
    y -= 15;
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

  return pdfDoc.save();
}
