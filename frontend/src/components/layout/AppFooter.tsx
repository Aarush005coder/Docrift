import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';

export function AppFooter() {
  return (
    <footer className="w-full border-t border-light-outline-variant bg-light-surface-container-lowest mt-auto">
      <div className="max-w-[1120px] mx-auto px-gutter-md md:px-page-margin py-gutter-xl">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-xl pb-gutter-xl border-b border-light-outline-variant">
          <div className="flex flex-col gap-gutter-sm lg:col-span-2">
            <Link to="/" className="inline-flex items-center gap-gutter-sm w-fit">
              <img
                src="/docrift-logo.png"
                alt="Docrift logo"
                className="w-[28px] h-[28px] object-contain shrink-0"
              />
              <span className="font-title text-title-md text-light-on-surface">Docrift</span>
            </Link>
            <p className="font-body text-body-sm text-light-on-surface-variant max-w-md">
              Turn ordinary DOCX, PDF, and TXT drafts into structured, editable, export-ready
              documents with clean typography, grounded charts, and branching flowcharts.
            </p>
            <div className="inline-flex items-center gap-gutter-xs text-light-on-surface-variant font-label text-label-sm">
              <ShieldCheck className="w-4 h-4 text-light-primary shrink-0" aria-hidden="true" />
              <span>Private workspace storage · DOCX, PDF &amp; TXT support</span>
            </div>
          </div>

          <div className="flex flex-col gap-gutter-xs">
            <h2 className="font-title text-title-sm text-light-on-surface mb-1">Product</h2>
            <a
              href="/#upload-workspace"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-primary"
            >
              Upload &amp; Enhance
            </a>
            <Link
              to="/templates"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-primary"
            >
              Template Library
            </Link>
            <a
              href="/#features"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-primary"
            >
              Features
            </a>
            <a
              href="/#how-it-works"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-primary"
            >
              How It Works
            </a>
          </div>

          <div className="flex flex-col gap-gutter-xs">
            <h2 className="font-title text-title-sm text-light-on-surface mb-1">Workspace &amp; Trust</h2>
            <Link
              to="/dashboard"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-primary"
            >
              My Documents
            </Link>
            <Link
              to="/history"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-primary"
            >
              Activity History
            </Link>
            <a
              href="/#security"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-primary"
            >
              Security &amp; Privacy
            </a>
            <a
              href="/#faq"
              className="font-body text-body-sm text-light-on-surface-variant hover:text-light-primary"
            >
              FAQ
            </a>
          </div>
        </div>

        <div className="pt-gutter-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-gutter-sm text-body-sm text-light-on-surface-variant">
          <span>Docrift Document Transformation Platform</span>
          <span>Uniform A4 PDF &amp; Editable DOCX Export</span>
        </div>
      </div>
    </footer>
  );
}
