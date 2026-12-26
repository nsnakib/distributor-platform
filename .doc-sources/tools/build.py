"""Usage: (cd .doc-sources/tools && npm install) && python3 .doc-sources/tools/build.py

Render all Markdown docs to PDF (next to their source in docs/) and assemble the numbered
development-team handoff folder with cross-links remapped to the numbered file names."""
import json, os, shutil, subprocess, sys, glob

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
SRC = f"{ROOT}/.doc-sources/docs"      # Markdown sources
DOCS = f"{ROOT}/docs"                   # published PDFs
TEAM = f"{ROOT}/development-team-docs"
HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.environ.get("DOC_BUILD_WORK", "/tmp/doc-build-work")
CHROME = "google-chrome"

os.makedirs(WORK, exist_ok=True)

# Combined ADR document (one PDF instead of 18)
adr_files = sorted(glob.glob(f"{SRC}/adr/0*.md"))
combined = ["| | |\n|---|---|\n| **Status** | Accepted |\n| **Owner** | Head of Engineering |\n| **Version** | 1.0 |\n| **Last updated** | 2026-12-15 |\n\n",
            "# Architecture Decision Records\n\nAll accepted ADRs in one document. Accepted ADRs are never edited; a new ADR supersedes an old one.\n\n"]
for f in adr_files:
    body = open(f).read().replace("\n# ADR", "\n## ADR", 1)
    body = body.replace("# ADR", "## ADR", 1).replace("\n## Context", "\n### Context") \
               .replace("\n## Decision", "\n### Decision").replace("\n## Consequences", "\n### Consequences") \
               .replace("\n## Alternatives considered", "\n### Alternatives considered")
    combined.append(body + "\n---\n\n")
adr_all = f"{SRC}/adr/all-adrs.md"
open(adr_all, "w").write("".join(combined))

# (source markdown, numbered team file name). None source = copy an existing PDF.
TEAM_ORDER = [
    (f"{SRC}/start-here.md", "00_Start_Here_Reading_Guide.pdf"),
    (None, "01_Product_Direction.pdf"),
    (f"{SRC}/product/prd.md", "02_Product_Requirements_PRD.pdf"),
    (f"{SRC}/reviews/2026-12-15-cto-review-resolution.md", "03_Decision_Record.pdf"),
    (f"{SRC}/architecture/system-architecture.md", "04_System_Architecture.pdf"),
    (f"{SRC}/architecture/tech-stack.md", "05_Tech_Stack.pdf"),
    (f"{SRC}/engineering/engineering-standards.md", "06_Engineering_Standards.pdf"),
    (f"{ROOT}/CONTRIBUTING.md", "07_Contributing_Guide.pdf"),
    (f"{SRC}/architecture/database-design.md", "08_Database_Design.pdf"),
    (f"{SRC}/architecture/api-design.md", "09_API_Design.pdf"),
    (f"{SRC}/design/ux-screen-inventory.md", "10_UX_Screen_Inventory.pdf"),
    (f"{SRC}/planning/project-plan.md", "11_Project_Plan.pdf"),
    (f"{SRC}/planning/backlog/database.md", "12_Backlog_Database.pdf"),
    (f"{SRC}/planning/backlog/backend.md", "13_Backlog_Backend.pdf"),
    (f"{SRC}/planning/backlog/frontend.md", "14_Backlog_Frontend.pdf"),
    (f"{SRC}/planning/backlog/platform-qa.md", "15_Backlog_Platform_QA.pdf"),
    (adr_all, "16_Architecture_Decision_Records.pdf"),
    (f"{SRC}/operations/cost-model.md", "17_Cost_Model.pdf"),
    (f"{SRC}/architecture/api-reference.md", "18_Internal_API_Reference.pdf"),
    (f"{SRC}/operations/slos-and-alerting.md", "19_SLOs_and_Alerting.pdf"),
    (f"{SRC}/operations/runbooks.md", "20_Operational_Runbooks.pdf"),
    (f"{SRC}/operations/security-review-asvs-l2.md", "21_Security_Review_ASVS_L2.pdf"),
    (f"{SRC}/operations/go-no-go-checklist.md", "22_Go_No_Go_Checklist.pdf"),
    (f"{SRC}/operations/pilot-tenant-onboarding-runbook.md", "23_Pilot_Onboarding_Runbook.pdf"),
    (f"{SRC}/operations/platform-tutorial.md", "24_Platform_Tutorial_Features_and_How_to_Run.pdf"),
    (f"{SRC}/operations/local-demo-guide.md", "25_Local_Demo_Guide.pdf"),
]

def render(md, pdf, linkmap=None):
    html = f"{WORK}/{os.path.basename(pdf)}.html"
    args = ["node", f"{HERE}/md2html.mjs", md, html] + ([linkmap] if linkmap else [])
    subprocess.run(args, check=True)
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-pdf-header-footer",
                    "--allow-file-access-from-files", "--virtual-time-budget=20000",
                    f"--print-to-pdf={pdf}", f"file://{html}"],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180)
    if not os.path.exists(pdf):
        sys.exit(f"failed: {pdf}")

missing = [m for m, _ in TEAM_ORDER if m and not os.path.exists(m)]
if missing:
    sys.exit("missing sources: " + ", ".join(missing))

# 1) PDFs next to every Markdown source in docs/ (links .md -> .pdf)
all_md = sorted(set(glob.glob(f"{SRC}/**/*.md", recursive=True)))
for md in all_md:
    out = DOCS + md[len(SRC):-3] + ".pdf"
    os.makedirs(os.path.dirname(out), exist_ok=True)
    render(md, out)
print(f"docs/: {len(all_md)} PDFs")

# 2) Team folder with numbered names and remapped links
if os.path.isdir(TEAM):
    shutil.rmtree(TEAM)
os.makedirs(TEAM)
lm = {m: name for m, name in TEAM_ORDER if m}
for f in adr_files:                      # links to single ADRs -> combined ADR PDF
    lm[f] = "16_Architecture_Decision_Records.pdf"
lm[f"{SRC}/adr"] = lm[f"{SRC}/adr/README.md"] = "16_Architecture_Decision_Records.pdf"
lm[f"{SRC}/planning/backlog"] = "13_Backlog_Backend.pdf"
lm[f"{ROOT}/distributor_platform_user_roles.pdf"] = lm[f"{ROOT}/.doc-sources/distributor_platform_user_roles.pdf"] = "01_Product_Direction.pdf"
lm_file = f"{WORK}/linkmap.json"
json.dump(lm, open(lm_file, "w"))
for md, name in TEAM_ORDER:
    out = f"{TEAM}/{name}"
    if md is None:
        shutil.copy(f"{ROOT}/distributor_platform_user_roles.pdf", out)
    else:
        render(md, out, lm_file)
print(f"team folder: {len(TEAM_ORDER)} PDFs")

# 3) Lead assignment docs (issued by the Development Team Lead)
LEADS_SRC = f"{ROOT}/.doc-sources/lead-assignments"
LEADS = f"{ROOT}/lead-assignments"
LEAD_NAMES = {
    "00-task-distribution-overview.md": "00_Task_Distribution_Overview.pdf",
    "01-dbms-lead-assignment.md": "01_DBMS_Lead_Assignment.pdf",
    "02-backend-lead-assignment.md": "02_Backend_Lead_Assignment.pdf",
    "03-frontend-lead-assignment.md": "03_Frontend_Lead_Assignment.pdf",
    "04-dbms-completion-report.md": "04_DBMS_Completion_Report.pdf",
}
def build_leads():
    os.makedirs(LEADS, exist_ok=True)
    for src, name in LEAD_NAMES.items():
        render(f"{LEADS_SRC}/{src}", f"{LEADS}/{name}")
    print(f"lead-assignments: {len(LEAD_NAMES)} PDFs")
build_leads()
