import type { TemplateSampleContent } from '../../shared/types';

export const MODERN_CORPORATE_SAMPLE: TemplateSampleContent = {
  coverTitle: 'Thermal Envelope &\nFacade Performance Report',
  coverSubtitle: 'Architectural Engineering Assessment',
  issueOrRef: 'REF NO. NB-2026-44',
  authorOrSender: 'Northbridge Building Physics',
  addressLines: [
    'NORTHBRIDGE ARCHITECTURE LAB',
    '14 MILLERS ROAD, VASANTH NAGAR',
    'BENGALURU 560052 · INDIA',
  ],
  recipientLines: ['Prepared for', 'Meridian Civic Estates Ltd.', 'Infrastructure Review Board'],
  dateLabel: 'December 2026 · v2.4',
  metadataRows: [
    ['Reference', 'NB-ARC-2026-044'],
    ['Issue Date', '17 Dec 2026'],
    ['Version', 'Final Draft · Rev 2.4'],
  ],
  sectionOneNumber: '01',
  sectionOneTitle: 'Daylight Autonomy & Envelope Shading',
  paragraphs: [
    'Measured solar heat gain across the south-west curtain wall fell by 31% after installing external recessed anodized fins angled at 28 degrees. Peak cooling demand shifted by 95 minutes past solar noon without reducing usable perimeter daylight.',
    'Acoustic glazing assemblies achieved STC 44 attenuation along the transit corridor facade while preserving unobstructed mullions at structural column bays.',
  ],
  bullets: [
    'Vertical louvre depth calibrated to 420 mm across floors three through eleven.',
    'Thermal bridge break strips isolate slab edges from exterior concrete cladding.',
    'Verified blower-door airtightness held steady at 0.58 ACH50 post commissioning.',
  ],
  pullQuote: 'Quiet architectural proportion begins with disciplined daylight control.',
  tableTitle: 'Facade Bay Assembly Schedule',
  tableHeaders: ['Assembly Code', 'Primary Material', 'U-Value (W/m²K)', 'Solar Factor'],
  tableRows: [
    ['CW-01', 'Triple Low-E IGU + Argon', '0.88', '0.24'],
    ['SP-04', 'Mineral Wool Insulated Panel', '0.22', 'N/A'],
    ['LV-09', 'Recessed Aluminium Fin System', '1.45', '0.18'],
    ['RF-02', 'High-Albedo Terracotta Screed', '0.19', '0.15'],
  ],
  figureCaption: 'Figure 1.2 — West elevation solar shading geometry across typical structural bay.',
};
