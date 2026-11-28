/**
 * Public Clinical Knowledge Base Seed Corpus (Section 4.3).
 * Public sources only: EULAR 2022 RA Recommendations, EMA SmPC/EPAR summaries,
 * and curated PubMed syntheses. Every document carries explicit license terms.
 */

export interface SeedKbDocument {
  slug: string;
  title: string;
  sourceType: 'EULAR_GUIDELINE' | 'EMA_SMPC' | 'PUBMED_ABSTRACT' | 'CLINICAL_REFERENCE';
  citation: string;
  url: string;
  license: string;
  reliabilityTier: number;
  publishedAt: string;
  chunks: { section: string; page: number; text: string }[];
}

export const CLINICAL_KB_CORPUS: SeedKbDocument[] = [
  {
    slug: 'eular-ra-2022',
    title: 'EULAR recommendations for the management of rheumatoid arthritis with synthetic and biological DMARDs: 2022 update',
    sourceType: 'EULAR_GUIDELINE',
    citation: 'Smolen JS, Landewé RBM, Bergstra SA, et al. Ann Rheum Dis. 2023;82(1):3-18.',
    url: 'https://ard.bmj.com/content/82/1/3',
    license: 'Open Access (CC BY-NC 4.0) — structured recommendation summaries',
    reliabilityTier: 1,
    publishedAt: '2023-01-01',
    chunks: [
      {
        section: 'Recommendation 1–3: Treat-to-Target & Monitoring',
        page: 5,
        text: 'Treatment should aim at reaching a target of sustained remission or low disease activity in every patient. Monitoring should be frequent in active disease (every 1–3 months). If there is no improvement by at most 3 months after the start of treatment, or the target has not been reached by 6 months, therapy should be adjusted.',
      },
      {
        section: 'Recommendation 4–6: csDMARDs & Glucocorticoids',
        page: 7,
        text: 'Methotrexate should be part of the first treatment strategy. Short-term glucocorticoids should be considered when initiating or changing csDMARDs, in different dose regimens and routes of administration, but should be tapered and discontinued as rapidly as clinically feasible (typically within 3 months).',
      },
      {
        section: 'Recommendation 8–9: bDMARDs & tsDMARDs',
        page: 9,
        text: 'If the treatment target is not achieved with the first csDMARD strategy and poor prognostic factors (such as RF/ACPA positivity, high disease activity, early erosions) are present, a bDMARD should be added; JAK inhibitors (tsDMARDs) may be considered, but pertinent cardiovascular and malignancy risk factors must be taken into account.',
      },
      {
        section: 'Recommendation 10: Tapering in Sustained Remission',
        page: 11,
        text: 'If a patient is in persistent remission after having tapered glucocorticoids, clinicians may consider tapering DMARDs, whether bDMARDs/tsDMARDs or csDMARDs, via dose reduction or interval spacing. Close monitoring is warranted after tapering because a proportion of patients experience flares and require re-escalation to the prior effective dose.',
      },
    ],
  },
  {
    slug: 'ema-smpc-methotrexate',
    title: 'EMA Product Information Summary: Methotrexate in Rheumatoid Arthritis',
    sourceType: 'EMA_SMPC',
    citation: 'EMA Summary of Product Characteristics — Methotrexate (once-weekly rheumatology dosing).',
    url: 'https://www.ema.europa.eu/en/medicines',
    license: 'EMA Public Document — © European Medicines Agency',
    reliabilityTier: 1,
    publishedAt: '2024-06-01',
    chunks: [
      {
        section: 'Posology and Safety Monitoring',
        page: 3,
        text: 'Methotrexate for rheumatoid arthritis is administered strictly once weekly (typically 10–25 mg/week) alongside folic acid supplementation. Routine laboratory monitoring includes complete blood count (CBC), liver transaminases (ALT/AST), and serum creatinine every 2–4 weeks after initiation or dose increase, and every 1–3 months during stable maintenance therapy.',
      },
      {
        section: 'Adverse Reactions and Hepatotoxicity',
        page: 6,
        text: 'Common adverse events include nausea, gastrointestinal intolerance, oral ulcers, and transient elevations in hepatic transaminases. Persistent transaminase elevations above 2–3x ULN, cytopenias, or declining renal function warrant clinical review and consideration of dose modification or temporary interruption.',
      },
    ],
  },
  {
    slug: 'ema-epar-adalimumab',
    title: 'EMA EPAR/SmPC Summary: Adalimumab (TNF-alpha inhibitor)',
    sourceType: 'EMA_SMPC',
    citation: 'EMA EPAR/SmPC — Adalimumab (Humira / biosimilars), Rheumatoid Arthritis.',
    url: 'https://www.ema.europa.eu/en/medicines/human/EPAR/humira',
    license: 'EMA Public Document — © European Medicines Agency',
    reliabilityTier: 1,
    publishedAt: '2024-09-01',
    chunks: [
      {
        section: 'Indication and Standard Dosing',
        page: 2,
        text: 'Standard adult rheumatoid arthritis dose of adalimumab is 40 mg administered subcutaneously every other week, typically in combination with methotrexate. Clinical response is usually achieved within 12 weeks of treatment; continuation should be reconsidered in patients not responding within this time period.',
      },
      {
        section: 'Special Warnings: Infections & Monitoring',
        page: 5,
        text: 'Patients treated with TNF antagonists are at increased risk of serious infections including tuberculosis reactivation and opportunistic infections. Periodic monitoring of blood counts and liver enzymes (every 3–6 months, or more frequently if co-prescribed with methotrexate) is recommended.',
      },
    ],
  },
  {
    slug: 'ema-epar-tocilizumab',
    title: 'EMA EPAR/SmPC Summary: Tocilizumab (IL-6 receptor antagonist)',
    sourceType: 'EMA_SMPC',
    citation: 'EMA EPAR/SmPC — Tocilizumab (RoActemra), Rheumatoid Arthritis.',
    url: 'https://www.ema.europa.eu/en/medicines/human/EPAR/roactemra',
    license: 'EMA Public Document — © European Medicines Agency',
    reliabilityTier: 1,
    publishedAt: '2024-09-01',
    chunks: [
      {
        section: 'Laboratory Monitoring & CRP Suppression',
        page: 4,
        text: 'Tocilizumab directly suppresses IL-6-mediated CRP synthesis, which can lower DAS28-CRP disproportionately relative to clinical joint inflammation; CDAI provides a CRP-independent activity assessment. Neutrophils, platelets, and hepatic transaminases should be monitored every 4–8 weeks initially and every 3 months thereafter.',
      },
    ],
  },
  {
    slug: 'ema-epar-jak-inhibitors',
    title: 'EMA PRAC/EPAR Safety Recommendations: JAK Inhibitors (Tofacitinib, Baricitinib, Upadacitinib)',
    sourceType: 'EMA_SMPC',
    citation: 'EMA Article 20 Referral — Janus kinase inhibitors in chronic inflammatory disorders (2023).',
    url: 'https://www.ema.europa.eu/en/medicines/human/referrals/janus-kinase-inhibitors-jaki',
    license: 'EMA Public Document — © European Medicines Agency',
    reliabilityTier: 1,
    publishedAt: '2023-03-10',
    chunks: [
      {
        section: 'Risk Minimisation & Patient Selection',
        page: 2,
        text: 'EMA recommends that JAK inhibitors (tofacitinib, baricitinib, upadacitinib, filgotinib) should only be used if no suitable treatment alternatives are available in patients aged 65 years or above, those at increased risk of major cardiovascular problems, current or long-term past smokers, and those at increased risk of cancer.',
      },
      {
        section: 'Safety Laboratory Monitoring',
        page: 4,
        text: 'Patients receiving JAK inhibitors require routine monitoring of lymphocytes, neutrophils, hemoglobin (CBC), hepatic transaminases (ALT/AST), lipids, and renal function approximately every 3 months during maintenance therapy.',
      },
    ],
  },
  {
    slug: 'pubmed-tapering-ra',
    title: 'Curated PubMed Evidence: Tapering bDMARDs/tsDMARDs in Sustained Remission RA',
    sourceType: 'PUBMED_ABSTRACT',
    citation: 'PubMed synthesis — TARA, RETRO, and ARCTIC REWIND tapering trials in rheumatoid arthritis.',
    url: 'https://pubmed.ncbi.nlm.nih.gov/',
    license: 'PubMed / NCBI Public Metadata & Abstract Synthesis',
    reliabilityTier: 2,
    publishedAt: '2024-01-15',
    chunks: [
      {
        section: 'Flare Rates and Predictors After Tapering',
        page: 1,
        text: 'Across randomized tapering trials (RETRO, TARA, ARCTIC REWIND), 25–45% of patients in sustained remission experience a flare within 12 months of tapering or spacing DMARDs, whereas the majority maintain low disease activity or remission. Seropositivity (RF/ACPA), shorter remission duration, higher baseline DAS28, and prior flares are associated with higher post-taper flare risk; most flaring patients regain remission upon re-escalating to the previous dose.',
      },
    ],
  },
  {
    slug: 'pubmed-treat-to-target',
    title: 'Curated PubMed Evidence: Treat-to-Target and Glucocorticoid Bridging in RA',
    sourceType: 'PUBMED_ABSTRACT',
    citation: 'PubMed synthesis — TICORA, BeSt, and GLORIA trials on tight control and glucocorticoid exposure.',
    url: 'https://pubmed.ncbi.nlm.nih.gov/',
    license: 'PubMed / NCBI Public Metadata & Abstract Synthesis',
    reliabilityTier: 2,
    publishedAt: '2024-03-01',
    chunks: [
      {
        section: 'Tight Control Outcomes & Steroid Toxicity',
        page: 1,
        text: 'Tight-control treat-to-target strategies significantly improve remission rates and reduce radiographic joint damage compared with routine care. Conversely, prolonged systemic glucocorticoid exposure beyond 3–6 months increases infection, osteoporosis, cardiovascular, and metabolic adverse events, motivating structured glucocorticoid taper reviews.',
      },
    ],
  },
];
