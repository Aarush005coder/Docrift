"""Expansion 90 templates across 9 specialized categories (10 per category)."""

from __future__ import annotations

from services.templates.spec_factory import TemplateCatalogBuilder


def populate_expansion_templates(builder: TemplateCatalogBuilder) -> None:
    """Register all 90 Expansion templates across 9 domain categories."""

    # ------------------------------------------------------------------
    # 6. RESUME & CV (10)
    # ------------------------------------------------------------------
    resume_specs = [
        (
            "ATS Classic",
            "Single-column ATS-safe resume using pure selectable text and clear section headings.",
            "single-column",
            1,
            "minimal-clean",
            True,
        ),
        (
            "Fresher Graduate",
            "Clean single-column campus/fresher resume highlighting projects, education, and internships.",
            "single-column",
            1,
            "left-rule",
            True,
        ),
        (
            "Software Developer",
            "Technical resume showcasing core stack, engineering achievements, and open-source links.",
            "single-column",
            1,
            "boxed-badge",
            True,
        ),
        (
            "Data and AI",
            "Quant-focused CV emphasizing ML systems, evaluation metrics, publications, and tools.",
            "single-column",
            1,
            "left-rule",
            True,
        ),
        (
            "Internship Applicant",
            "Concise student CV foregrounding coursework, academic projects, and relevant certifications.",
            "single-column",
            1,
            "minimal-clean",
            True,
        ),
        (
            "Executive CV",
            "Senior leadership curriculum vitae with strategic summary band and board experience.",
            "top-band",
            1,
            "band",
            False,
        ),
        (
            "Academic CV",
            "Comprehensive faculty/research CV ordered by publications, grants, and teaching roles.",
            "single-column",
            1,
            "academic-formal",
            False,
        ),
        (
            "Designer Sidebar",
            "Two-zone creative CV placing contact/skills in a clean left rail and work history right.",
            "left-sidebar",
            1,
            "editorial-serif",
            False,
        ),
        (
            "Career Switcher",
            "Skills-first functional CV bridging transferable accomplishments to a target domain.",
            "card-sections",
            1,
            "left-rule",
            False,
        ),
        (
            "One-Page Compact",
            "Tightly paced single-page A4 resume engineered for dense experience without overflow.",
            "single-column",
            1,
            "minimal-clean",
            True,
        ),
    ]
    for i, (name, desc, arch, cols, tb, is_ats) in enumerate(resume_specs):
        builder.add(
            name=name,
            category="resume_cv",
            description=desc,
            archetype=arch,  # type: ignore[arg-type]
            columns=cols,
            title_block=tb,  # type: ignore[arg-type]
            font_pair_idx=i,
            purpose=["resume", "cv", "career"],
            document_type="resume",
            audience_type="professional",
            recommended_audience_label="Job Seekers, Graduates & Academics",
            visual_density="light" if is_ats else "balanced",
            blocks=["metadata-strip", "timeline"] if not is_ats else ["metadata-strip"],
            ats_friendly=is_ats,
            color_idx=i,
            preferred_margins=[15, 16, 15, 16] if "Compact" in name else [18, 18, 18, 18],
            hf_override=(False, "right", not is_ats, False, "none" if is_ats else "right"),
        )

    # ------------------------------------------------------------------
    # 7. LETTERS & CORRESPONDENCE (10)
    # ------------------------------------------------------------------
    letter_specs = [
        (
            "Formal Business Letter",
            "Structured letterhead layout with recipient block, subject line, and signature.",
            "single-column",
            "left-rule",
        ),
        (
            "Cover Letter Classic",
            "Traditional serif/sans application letter matching classic single-column CVs.",
            "single-column",
            "minimal-clean",
        ),
        (
            "Cover Letter Modern",
            "Clean contemporary header stripe paired with concise narrative paragraphs.",
            "top-band",
            "band",
        ),
        (
            "Recommendation Letter",
            "Institutional endorsement letter featuring referee credentials and structured evaluation.",
            "single-column",
            "academic-formal",
        ),
        (
            "Internship Request",
            "Focused student internship outreach letter with availability dates and key skills.",
            "single-column",
            "left-rule",
        ),
        (
            "Offer Letter",
            "Formal employment offer draft detailing compensation summary, role, and acceptance sign-off.",
            "form-grid",
            "band",
        ),
        (
            "Resignation Letter",
            "Concise, courteous notice letter stating final working date and handover commitment.",
            "single-column",
            "minimal-clean",
        ),
        (
            "Office Memo",
            "Internal To/From/Date/Subject memorandum header block for rapid team distribution.",
            "top-band",
            "boxed-badge",
        ),
        (
            "Invitation Letter",
            "Welcoming correspondence format for speakers, guests, and official programmes.",
            "single-column",
            "centered",
        ),
        (
            "Complaint Letter",
            "Clear chronological grievance/issue escalation letter with reference metadata.",
            "single-column",
            "left-rule",
        ),
    ]
    for i, (name, desc, arch, tb) in enumerate(letter_specs):
        builder.add(
            name=name,
            category="letters_correspondence",
            description=desc,
            archetype=arch,  # type: ignore[arg-type]
            title_block=tb,  # type: ignore[arg-type]
            font_pair_idx=i + 1,
            purpose=["letter", "correspondence"],
            document_type="letter",
            audience_type="professional",
            recommended_audience_label="Formal Business & Personal Correspondence",
            visual_density="light",
            blocks=["metadata-strip", "signature"],
            color_idx=i + 3,
        )

    # ------------------------------------------------------------------
    # 8. FINANCE & BILLING (10)
    # ------------------------------------------------------------------
    finance_specs = [
        (
            "Service Invoice",
            "Clean billing invoice with deterministic Decimal line totals and payment terms.",
            "ledger",
            "band",
        ),
        (
            "GST Invoice",
            "REFERENCE: Editable GST-style invoice layout with deterministic CGST/SGST/IGST Decimal arithmetic (no compliance claim).",
            "ledger",
            "boxed-badge",
        ),
        (
            "Proforma Invoice",
            "Pre-shipment / pre-payment estimate layout using exact Decimal line calculations.",
            "ledger",
            "left-rule",
        ),
        (
            "Quotation",
            "Commercial price quotation comparing deliverables, unit rates, and validity terms.",
            "ledger",
            "band",
        ),
        (
            "Purchase Order",
            "Formal buyer PO ledger listing SKU rows, delivery terms, and authorization block.",
            "form-grid",
            "left-rule",
        ),
        (
            "Payment Receipt",
            "Compact payment acknowledgement receipt recording amount paid and transaction ref.",
            "card-sections",
            "centered",
        ),
        (
            "Expense Report",
            "Reimbursement expense sheet aggregating dated line items by category.",
            "ledger",
            "minimal-clean",
        ),
        (
            "Budget Plan",
            "Structured departmental or project budget comparing allocated vs projected lines.",
            "ledger",
            "top-band" if False else "left-rule",
        ),
        (
            "Salary Slip",
            "Monthly earnings and deductions statement with editable components (non-statutory draft).",
            "form-grid",
            "boxed-badge",
        ),
        (
            "Financial Summary",
            "Quarterly/annual financial overview combining KPI strips and tabular statements.",
            "top-band",
            "band",
        ),
    ]
    for i, (name, desc, arch, tb) in enumerate(finance_specs):
        builder.add(
            name=name,
            category="finance_billing",
            description=desc.replace("REFERENCE: ", ""),
            archetype=arch,  # type: ignore[arg-type]
            title_block=tb,  # type: ignore[arg-type]
            font_pair_idx=i + 2,
            purpose=["finance", "billing", "invoice"],
            document_type="finance",
            audience_type="professional",
            recommended_audience_label="Freelancers, Finance & Operations",
            visual_density="balanced",
            blocks=["metadata-strip", "comparison-table", "signature"],
            disclaimer_kind="finance_non_statutory",
            preferred_table="ledger-double",
            color_idx=i + 1,
        )

    # ------------------------------------------------------------------
    # 9. LEGAL & AGREEMENTS (10)
    # ------------------------------------------------------------------
    legal_specs = [
        ("Non-Disclosure Agreement", "Editable mutual/one-way confidentiality agreement draft with numbered clauses."),
        ("Service Agreement", "Master client services draft covering scope, fees, IP terms, and signatures."),
        ("Freelance Contract", "Independent contractor engagement draft with milestones and payment terms."),
        (
            "Internship Agreement",
            "Structured trainee/intern engagement outline specifying duration, stipend, and supervision.",
        ),
        (
            "Memorandum of Understanding",
            "Joint cooperation MoU draft articulating shared goals and non-binding intent.",
        ),
        ("Partnership Outline", "Foundational partnership term sheet covering roles, capital split, and exits."),
        (
            "Rental Agreement Draft",
            "Residential/office lease outline listing premises, deposit, rent, and notice terms.",
        ),
        ("Terms of Service", "Structured SaaS/platform terms draft organized into clear legal sections."),
        ("Privacy Policy", "Data handling and user rights disclosure template organized by processing categories."),
        ("Consent Form", "Clear participant/parental informed consent draft with explicit sign-off table."),
    ]
    for i, (name, desc) in enumerate(legal_specs):
        builder.add(
            name=name,
            category="legal_agreements",
            description=f"{desc} Editable draft only; not legal advice.",
            archetype="single-column" if i % 3 != 1 else "form-grid",
            title_block="academic-formal" if i % 2 == 0 else "minimal-clean",
            heading_numbering="decimal",
            font_pair_idx=i + 4,
            purpose=["legal", "agreement", "contract"],
            document_type="legal",
            audience_type="professional",
            recommended_audience_label="Founders, Ops & Counsel Review Drafts",
            visual_density="light",
            blocks=["callout", "signature"],
            disclaimer_kind="legal_draft",
            color_idx=5,
        )

    # ------------------------------------------------------------------
    # 10. MARKETING & SALES (10)
    # ------------------------------------------------------------------
    mkt_specs = [
        (
            "Product One-Pager",
            "High-impact single-page A4 sheet contrasting problem, solution, KPIs, and CTA.",
            "swiss-grid",
            2,
            "band",
        ),
        (
            "Sales Proposal",
            "Client-winning pitch structured around ROI metrics, timeline, and pricing tiers.",
            "cover-led",
            1,
            "left-rule",
        ),
        (
            "Customer Case Study",
            "Challenge-Solution-Outcome layout featuring prominent metric KPIs and customer quote.",
            "right-sidebar",
            1,
            "editorial-serif",
        ),
        (
            "White Paper",
            "Deep industry thought-leadership monograph pairing cover page with executive insights.",
            "cover-led",
            1,
            "academic-formal",
        ),
        (
            "Campaign Brief",
            "Structured marketing brief specifying target personas, channels, deliverables, and KPIs.",
            "card-sections",
            1,
            "boxed-badge",
        ),
        (
            "Media Kit",
            "Press-ready overview presenting brand milestones, audience stats, and leadership bios.",
            "left-sidebar",
            1,
            "band",
        ),
        (
            "Press Release",
            "Clean journalistic news release with dateline, headline, quotes, and media contact.",
            "single-column",
            1,
            "minimal-clean",
        ),
        (
            "Product Catalogue",
            "Two-column SKU & specification showcase structured for clean product comparison.",
            "two-column",
            2,
            "boxed-badge",
        ),
        (
            "Service Brochure",
            "Two-column promotional service overview framed for scannable client handouts.",
            "two-column",
            2,
            "editorial-serif",
        ),
        (
            "Sponsorship Deck Document",
            "A4 landscape sponsor prospectus highlighting event reach, tiers, and benefits.",
            "landscape-board",
            2,
            "band",
        ),
    ]
    for i, (name, desc, arch, cols, tb) in enumerate(mkt_specs):
        orient = "landscape" if arch == "landscape-board" else "portrait"
        builder.add(
            name=name,
            category="marketing_sales",
            description=desc,
            archetype=arch,  # type: ignore[arg-type]
            columns=cols,
            orientation=orient,
            title_block=tb,  # type: ignore[arg-type]
            font_pair_idx=i + 3,
            purpose=["marketing", "sales", "brochure"],
            document_type="marketing",
            audience_type="professional",
            recommended_audience_label="Growth, Marketing & Sales Teams",
            visual_density="rich",
            blocks=["kpi-row", "pull-quote", "comparison-table"],
            color_idx=i + 2,
        )

    # ------------------------------------------------------------------
    # 11. TECHNICAL & DEVELOPER (10)
    # ------------------------------------------------------------------
    tech_specs = [
        (
            "API Reference",
            "Endpoint catalogue layout with monospace paths, request/response tables, and status codes.",
            "side-rail",
            1,
            "boxed-badge",
        ),
        (
            "Software Requirements Specification",
            "IEEE-style numbered SRS covering functional, non-functional, and interface specs.",
            "cover-led",
            1,
            "academic-formal",
        ),
        (
            "System Design Document",
            "REFERENCE: Numbered architecture specification featuring TOC, components, and trade-offs.",
            "cover-led",
            1,
            "left-rule",
        ),
        (
            "Architecture Decision Record",
            "Concise ADR capturing context, options evaluated, decision, and consequences.",
            "single-column",
            1,
            "minimal-clean",
        ),
        (
            "User Manual",
            "Step-by-step product guide with callout tips, numbered workflows, and troubleshooting tables.",
            "right-sidebar",
            1,
            "band",
        ),
        (
            "Release Notes",
            "Structured changelog grouped cleanly into Features, Fixes, Breaking Changes, and Upgrade steps.",
            "timeline",
            1,
            "boxed-badge",
        ),
        (
            "Incident Postmortem",
            "Blameless root-cause review capturing timeline, customer impact, and corrective actions.",
            "form-grid",
            1,
            "left-rule",
        ),
        (
            "Test Plan",
            "QA execution matrix covering test scope, environments, pass criteria, and sign-off.",
            "single-column",
            1,
            "academic-formal",
        ),
        (
            "Hackathon Submission",
            "Rapid project showcase highlighting problem, architecture diagram space, and impact.",
            "card-sections",
            1,
            "band",
        ),
        (
            "Model Card",
            "AI model documentation sheet detailing training data, intended use, metrics, and limitations.",
            "swiss-grid",
            2,
            "boxed-badge",
        ),
    ]
    for i, (name, desc, arch, cols, tb) in enumerate(tech_specs):
        builder.add(
            name=name,
            category="technical_developer",
            description=desc.replace("REFERENCE: ", ""),
            archetype=arch,  # type: ignore[arg-type]
            columns=cols,
            title_block=tb,  # type: ignore[arg-type]
            heading_numbering="decimal",
            font_pair_idx=i,
            purpose=["technical", "engineering", "documentation"],
            document_type="technical",
            audience_type="college",
            recommended_audience_label="Engineers, Architects & Dev Teams",
            visual_density="balanced",
            blocks=["cover", "toc", "callout", "comparison-table"]
            if "System Design" in name or "Software Requirements" in name
            else ["callout", "comparison-table"],
            color_idx=i + 4,
            chart_style="indigo",
        )

    # ------------------------------------------------------------------
    # 12. EDUCATION & TEACHING (10)
    # ------------------------------------------------------------------
    edu_specs = [
        (
            "Lesson Plan",
            "Structured classroom delivery plan detailing objectives, materials, pacing, and assessment.",
            "form-grid",
            1,
            "left-rule",
        ),
        (
            "Course Syllabus",
            "Semester outline featuring grading weights, weekly schedule table, and academic policies.",
            "top-band",
            1,
            "band",
        ),
        (
            "Question Paper",
            "Clean examination paper with section headings, marks column, and clear instructions.",
            "single-column",
            1,
            "academic-formal",
        ),
        (
            "Worksheet",
            "Student practice worksheet with numbered prompts, tables, and structured response boxes.",
            "card-sections",
            1,
            "boxed-badge",
        ),
        (
            "Answer Key",
            "Matching grading rubric and worked solution guide keyed cleanly to question numbers.",
            "single-column",
            1,
            "minimal-clean",
        ),
        (
            "Study Guide",
            "Exam preparation guide pairing summary callouts with key terminology tables.",
            "margin-notes",
            1,
            "left-rule",
        ),
        (
            "Revision Sheet",
            "Two-column high-density summary sheet ideal for last-mile formula and concept review.",
            "two-column",
            2,
            "boxed-badge",
        ),
        (
            "Lab Manual",
            "Step-by-step instructional lab workbook covering safety, procedure, and observation tables.",
            "side-rail",
            1,
            "academic-formal",
        ),
        (
            "Workshop Handbook",
            "Participant workbook formatted with timeline agenda, exercises, and notes panels.",
            "cover-led",
            1,
            "band",
        ),
        (
            "Student Progress Report",
            "Periodic academic assessment summary covering subject scores, remarks, and attendance.",
            "form-grid",
            1,
            "centered",
        ),
    ]
    for i, (name, desc, arch, cols, tb) in enumerate(edu_specs):
        builder.add(
            name=name,
            category="education_teaching",
            description=desc,
            archetype=arch,  # type: ignore[arg-type]
            columns=cols,
            title_block=tb,  # type: ignore[arg-type]
            heading_numbering="decimal" if "Syllabus" in name or "Manual" in name else "none",
            font_pair_idx=i + 2,
            purpose=["education", "teaching", "study"],
            document_type="academic",
            audience_type="school",
            recommended_audience_label="School, Senior Secondary & Educators",
            visual_density="balanced",
            blocks=["metadata-strip", "callout", "comparison-table"],
            color_idx=i + 6,
        )

    # ------------------------------------------------------------------
    # 13. CERTIFICATES & EVENTS (10)
    # ------------------------------------------------------------------
    cert_specs = [
        (
            "Achievement Certificate",
            "REFERENCE: Original landscape A4 achievement certificate with double border frame (no real institution seals).",
            "certificate-frame",
            "landscape",
            1,
            "certificate-crested",
        ),
        (
            "Participation Certificate",
            "Original landscape A4 participation recognition frame with recipient & signatory lines.",
            "certificate-frame",
            "landscape",
            1,
            "certificate-crested",
        ),
        (
            "Course Completion Certificate",
            "Original A4 landscape completion certificate tracking hours/modules completed.",
            "certificate-frame",
            "landscape",
            1,
            "centered",
        ),
        (
            "Appreciation Certificate",
            "Clean framed token of appreciation with subtle accent rule and custom signatory.",
            "certificate-frame",
            "landscape",
            1,
            "certificate-crested",
        ),
        (
            "Event Programme",
            "Multi-session conference/ceremony booklet schedule arranged across clear time blocks.",
            "timeline",
            "portrait",
            1,
            "editorial-serif",
        ),
        (
            "Event Agenda",
            "Crisp chronological schedule detailing speaker slots, rooms, and break intervals.",
            "timeline",
            "portrait",
            1,
            "left-rule",
        ),
        (
            "Conference Handout",
            "Two-column A4 event reference sheet highlighting tracks, venue map space, and takeaways.",
            "two-column",
            "portrait",
            2,
            "boxed-badge",
        ),
        (
            "Event Report",
            "Post-event wrap-up summarizing attendance KPIs, session highlights, and feedback metrics.",
            "top-band",
            "portrait",
            1,
            "band",
        ),
        (
            "Invitation Flyer",
            "Visual A4 portrait event invitation highlighting date, venue, speakers, and RSVP details.",
            "card-sections",
            "portrait",
            1,
            "centered",
        ),
        (
            "Volunteer Certificate",
            "Original framed community/volunteer service acknowledgement (no official emblem).",
            "certificate-frame",
            "landscape",
            1,
            "centered",
        ),
    ]
    for i, (name, desc, arch, orient, cols, tb) in enumerate(cert_specs):
        is_cert = "Certificate" in name
        builder.add(
            name=name,
            category="certificates_events",
            description=desc.replace("REFERENCE: ", ""),
            archetype=arch,  # type: ignore[arg-type]
            orientation=orient,
            columns=cols,
            title_block=tb,  # type: ignore[arg-type]
            font_pair_idx=i + 4,
            purpose=["certificate", "event"],
            document_type="creative",
            audience_type="professional",
            recommended_audience_label="Organisers, Educators & Event Hosts",
            visual_density="rich",
            blocks=["metadata-strip", "signature"] if is_cert else ["timeline", "callout"],
            disclaimer_kind="certificate_original" if is_cert else "none",
            color_idx=i + 1,
            hf_override=(False, "center", False, False, "none") if is_cert else None,
        )

    # ------------------------------------------------------------------
    # 14. GOVERNMENT & APPLICATIONS (10)
    # ------------------------------------------------------------------
    gov_specs = [
        (
            "Leave Application",
            "REFERENCE: Bilingual-ready English & Hindi (Devanagari) formal leave request draft.",
            "single-column",
            "minimal-clean",
        ),
        (
            "Scholarship Application",
            "Editable student financial-aid and merit scholarship application statement draft.",
            "form-grid",
            "academic-formal",
        ),
        (
            "Bonafide Certificate Request",
            "Formal student/employee request letter asking an office for verification issuance.",
            "single-column",
            "left-rule",
        ),
        (
            "RTI Application Draft",
            "Structured Right to Information style query draft (user review required; not official form).",
            "form-grid",
            "minimal-clean",
        ),
        (
            "Official Representation",
            "Formal civic or departmental representation letter summarizing facts and requested relief.",
            "single-column",
            "left-rule",
        ),
        (
            "No Objection Certificate Request",
            "Concise NOC application draft specifying travel/employment/event details.",
            "single-column",
            "minimal-clean",
        ),
        (
            "Grievance Letter",
            "Chronological public/institutional grievance petition detailing dates and prior references.",
            "single-column",
            "academic-formal",
        ),
        (
            "Self Declaration",
            "Clean self-attestation statement format carrying date, place, and applicant signature.",
            "single-column",
            "centered",
        ),
        (
            "Tender Response",
            "Structured commercial/technical bid cover submission with compliance checklist table.",
            "top-band",
            "boxed-badge",
        ),
        (
            "Grant Application",
            "Project funding application covering objectives, deliverables, budget summary, and timeline.",
            "cover-led",
            "left-rule",
        ),
    ]
    for i, (name, desc, arch, tb) in enumerate(gov_specs):
        builder.add(
            name=name,
            category="government_applications",
            description=f"{desc.replace('REFERENCE: ', '')} Editable draft only; not an official government form.",
            archetype=arch,  # type: ignore[arg-type]
            title_block=tb,  # type: ignore[arg-type]
            font_pair_idx=i % 4,
            purpose=["application", "government", "india", "hindi"],
            document_type="general",
            audience_type="professional",
            recommended_audience_label="Students, Citizens & Institutional Drafts",
            visual_density="light",
            blocks=["metadata-strip", "callout", "signature"],
            disclaimer_kind="government_draft",
            color_idx=0,
        )
