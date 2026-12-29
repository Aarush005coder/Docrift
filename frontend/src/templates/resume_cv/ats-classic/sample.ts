import type { TemplateSampleContent } from '../../shared/types';

export const ATS_CLASSIC_SAMPLE: TemplateSampleContent = {
  coverTitle: 'ARJUN MEHTA',
  coverSubtitle: 'Bengaluru, India  |  arjun.mehta@example.org  |  +91 98000 12345  |  github.com/amehta',
  issueOrRef: 'Senior Software Engineer · Resume',
  authorOrSender: 'ARJUN MEHTA',
  addressLines: ['Bengaluru, Karnataka'],
  recipientLines: [],
  dateLabel: 'Updated December 2026',
  metadataRows: [
    ['NORTHSTAR SYSTEMS — Senior Software Engineer', 'Jan 2023 – Present'],
    ['PRISM DATA LABS — Backend Developer', 'Jul 2020 – Dec 2022'],
  ],
  sectionOneNumber: '',
  sectionOneTitle: 'TECHNICAL PROJECT EXPERIENCE',
  paragraphs: [
    'Distributed backend and document engineering specialist with 6+ years building high-throughput Python, Django, TypeScript, and PostgreSQL production systems with measurable latency and reliability gains.',
    'Led the redesign of an A4 pagination and deterministic DOCX/PDF generation service, eliminating font substitution drift across 160+ document layouts while preserving 100% selectable text.',
  ],
  bullets: [
    'Reduced p95 document export time from 4.8s to 1.4s through worker pooling and streamed XML serialization.',
    'Authored automated schema and integration test suites maintaining 99.4% nightly regression stability.',
    'Mentored 5 junior engineers across code review standards, SQL query optimization, and security auditing.',
  ],
  pullQuote: '',
  tableTitle: 'CERTIFICATIONS & TECHNICAL COMPETENCY MATRIX',
  tableHeaders: ['Domain', 'Verified Tools / Standards', 'Proficiency', 'Last Verified'],
  tableRows: [
    ['Backend Systems', 'Python 3.13, Django 6, DRF, PostgreSQL', 'Expert', '2026'],
    ['Frontend Stack', 'React 19, TypeScript, Vite, Tailwind CSS', 'Advanced', '2026'],
    ['Document Engines', 'python-docx, OpenXML, LibreOffice, pypdf', 'Expert', '2026'],
    ['Testing & QA', 'Pytest, Vitest, Playwright, OWASP Checks', 'Advanced', '2025'],
  ],
  figureCaption: 'Verified machine-readable ATS skill & certification table.',
};
