import { SupportedCurrency } from '@/lib/tax/types';

export interface WashSaleGuidance {
  jurisdictionLabel: string;
  ruleSummary: string;
  reentryWindowDays: number;
  correlatedAlternativeTip: string;
  disclaimer: string;
}

const GUIDANCE_BY_CURRENCY: Record<SupportedCurrency, WashSaleGuidance> = {
  USD: {
    jurisdictionLabel: 'United States (IRS)',
    ruleSummary:
      'Under current U.S. tax rules, Section 1091 wash-sale restrictions traditionally apply to securities, though Congress has repeatedly proposed extending 30-day wash-sale rules to digital assets and economic-substance principles still apply.',
    reentryWindowDays: 30,
    correlatedAlternativeTip:
      'Harvesting into USDC locks in your loss cleanly. If you want continued market exposure right away, consider waiting 30 days before repurchasing the identical token—or rotate into a non-identical asset (e.g., jitoSOL vs. a single altcoin) after consulting a CPA.',
    disclaimer:
      'Informational only — Harvest is not a licensed CPA or tax advisor. Verify rules with your tax professional before filing.',
  },
  EUR: {
    jurisdictionLabel: 'European Union (Local Member Rules Vary)',
    ruleSummary:
      'Holding-period exemptions and loss-offset rules differ across EU jurisdictions (e.g., Germany 1-year rule vs. flat capital gains regimes). Some countries restrict same-day repurchase schemes.',
    reentryWindowDays: 30,
    correlatedAlternativeTip:
      'Swapping into USDC realizes the capital disposal before year-end. Check local tax-lot and re-entry waiting windows before buying back the exact same token.',
    disclaimer:
      'Informational only — consult a local tax advisor in your EU member state before filing.',
  },
  GBP: {
    jurisdictionLabel: 'United Kingdom (HMRC Bed & Breakfasting)',
    ruleSummary:
      'HMRC applies strict 30-day "bed and breakfasting" matching rules: if you rebuy the same token within 30 days of selling, the disposal matches against your new purchase instead of locking in your older cost basis.',
    reentryWindowDays: 30,
    correlatedAlternativeTip:
      'Hold USDC (or switch into a genuinely different asset) for at least 31 days before repurchasing the harvested token so HMRC recognizes the realized loss in the current tax year.',
    disclaimer:
      'Informational only — verify HMRC Section 104 pooling and 30-day matching rules with a UK accountant.',
  },
  CAD: {
    jurisdictionLabel: 'Canada (CRA Superficial Loss Rule)',
    ruleSummary:
      'Canada enforces a 30-day superficial loss rule: if you or an affiliated person acquires the same property within 30 days before or after the sale and still holds it at day 30, the capital loss is denied.',
    reentryWindowDays: 30,
    correlatedAlternativeTip:
      'Swap into USDC and wait at least 31 days before re-entering the identical asset to preserve your realized capital loss.',
    disclaimer:
      'Informational only — confirm CRA adjusted cost base (ACB) and superficial loss treatment with a tax advisor.',
  },
  AUD: {
    jurisdictionLabel: 'Australia (ATO Wash-Sale Guidance)',
    ruleSummary:
      'The ATO actively scrutinizes wash sales where an asset is disposed of near year-end solely to generate a capital loss and immediately reacquired.',
    reentryWindowDays: 30,
    correlatedAlternativeTip:
      'Rotate proceeds into USDC for genuine portfolio rebalancing rather than immediately buying back the identical token.',
    disclaimer:
      'Informational only — consult a registered Australian tax agent regarding ATO CGT rules.',
  },
  NGN: {
    jurisdictionLabel: 'Nigeria (FIRS Digital Asset Framework)',
    ruleSummary:
      'Capital gains from digital asset disposals are subject to local reporting; maintaining timestamped market valuations in NGN simplifies year-end compliance.',
    reentryWindowDays: 30,
    correlatedAlternativeTip:
      'Settling harvested positions into USDC gives a transparent onchain disposal trail with CoinGecko FX conversion rates.',
    disclaimer:
      'Informational only — verify current FIRS digital asset tax obligations with a qualified local practitioner.',
  },
};

export function getWashSaleNotice(currency: SupportedCurrency): WashSaleGuidance {
  return GUIDANCE_BY_CURRENCY[currency] ?? GUIDANCE_BY_CURRENCY.USD;
}
