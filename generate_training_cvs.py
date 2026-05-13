"""Generate 100 realistic synthetic CV PDFs for testing."""

from __future__ import annotations

import random
from pathlib import Path

from fpdf import FPDF

OUT_DIR = Path(__file__).parent / "training"
OUT_DIR.mkdir(exist_ok=True)

random.seed(42)

# ── Data pools ────────────────────────────────────────────────────────────────

EN_FIRST = [
    "James","Oliver","William","Benjamin","Lucas","Henry","Alexander","Mason",
    "Ethan","Daniel","Matthew","Jackson","Sebastian","Aiden","Logan","Emma",
    "Olivia","Ava","Sophia","Isabella","Mia","Charlotte","Amelia","Harper",
    "Evelyn","Abigail","Emily","Elizabeth","Sofia","Avery","Ella","Scarlett",
    "Victoria","Madison","Luna","Grace","Chloe","Penelope","Layla","Riley",
]
EN_LAST = [
    "Smith","Johnson","Williams","Brown","Jones","Garcia","Miller","Davis",
    "Wilson","Taylor","Anderson","Thomas","Jackson","White","Harris","Martin",
    "Thompson","Moore","Young","Allen","King","Wright","Scott","Torres",
    "Nguyen","Hill","Flores","Green","Adams","Nelson","Baker","Hall","Rivera",
    "Campbell","Mitchell","Carter","Roberts","Phillips","Evans","Turner",
]
FR_FIRST = [
    "Julien","Antoine","Nicolas","Thomas","Pierre","Alexandre","Hugo","Lucas",
    "Maxime","Romain","Théo","Clément","Baptiste","Paul","Mathieu","Sophie",
    "Camille","Lucie","Emma","Léa","Manon","Chloé","Sarah","Alice","Laura",
    "Marie","Inès","Amélie","Jade","Clara","Océane","Margot","Pauline","Anaïs",
]
FR_LAST = [
    "Martin","Bernard","Dubois","Thomas","Robert","Richard","Petit","Durand",
    "Leroy","Moreau","Simon","Laurent","Lefebvre","Michel","Garcia","David",
    "Bertrand","Roux","Vincent","Fournier","Morel","Girard","André","Mercier",
    "Dupont","Lambert","Bonnet","François","Martinez","Legrand","Garnier",
]

SENIORITY = ["Junior","Mid","Senior","Senior","Lead"]

INDUSTRIES = {
    "Software Engineering": {
        "titles": ["Software Engineer","Backend Developer","Full Stack Developer",
                   "Frontend Engineer","DevOps Engineer","Data Engineer","ML Engineer"],
        "skills": ["Python","JavaScript","TypeScript","React","Node.js","Docker",
                   "Kubernetes","PostgreSQL","MongoDB","Redis","AWS","GCP","Azure",
                   "FastAPI","Django","Spring Boot","Git","CI/CD","REST APIs","GraphQL",
                   "Microservices","Linux","Terraform","SQL","Java","Go","Rust"],
    },
    "Data Science": {
        "titles": ["Data Scientist","Data Analyst","Business Intelligence Analyst",
                   "Machine Learning Engineer","AI Researcher"],
        "skills": ["Python","R","SQL","Pandas","NumPy","Scikit-learn","TensorFlow",
                   "PyTorch","Tableau","Power BI","Excel","Statistics","A/B Testing",
                   "Data Visualization","Spark","Hadoop","NLP","Computer Vision",
                   "Jupyter","Matplotlib","Seaborn","dbt","Airflow"],
    },
    "Marketing": {
        "titles": ["Marketing Manager","Digital Marketing Specialist","Content Strategist",
                   "SEO Specialist","Social Media Manager","Growth Hacker","Brand Manager"],
        "skills": ["SEO","SEM","Google Analytics","Facebook Ads","Content Marketing",
                   "Copywriting","Email Marketing","HubSpot","Salesforce","Adobe Creative Suite",
                   "Social Media","A/B Testing","CRM","Campaign Management","Branding",
                   "Market Research","Google Ads","Mailchimp","WordPress"],
    },
    "Finance": {
        "titles": ["Financial Analyst","Accountant","Controller","CFO","Budget Analyst",
                   "Investment Analyst","Risk Manager","Auditor"],
        "skills": ["Excel","Financial Modeling","SAP","QuickBooks","Bloomberg",
                   "IFRS","GAAP","Budgeting","Forecasting","Variance Analysis",
                   "SQL","Power BI","Risk Management","Audit","Tax Compliance",
                   "Financial Reporting","Treasury","Cost Accounting"],
    },
    "HR": {
        "titles": ["HR Manager","Talent Acquisition Specialist","Recruiter",
                   "HR Business Partner","People Operations Manager","L&D Specialist"],
        "skills": ["Recruitment","Onboarding","Performance Management","HRIS",
                   "Workday","BambooHR","Employment Law","Compensation","Benefits",
                   "Employee Relations","Training","LinkedIn Recruiter","ATS","Payroll",
                   "Succession Planning","Diversity & Inclusion"],
    },
    "Design": {
        "titles": ["UX Designer","UI Designer","Product Designer","Graphic Designer",
                   "Design Lead","Creative Director"],
        "skills": ["Figma","Sketch","Adobe XD","Illustrator","Photoshop","InDesign",
                   "User Research","Prototyping","Wireframing","Design Systems",
                   "Accessibility","Motion Design","Branding","Typography","CSS","HTML"],
    },
    "Sales": {
        "titles": ["Sales Manager","Account Executive","Business Development Manager",
                   "Sales Engineer","Customer Success Manager","Regional Sales Director"],
        "skills": ["Salesforce","CRM","Cold Calling","Pipeline Management","Negotiation",
                   "Account Management","SaaS Sales","B2B Sales","Forecasting","HubSpot",
                   "Presentation Skills","Contract Negotiation","Upselling","Customer Retention"],
    },
}

EN_COMPANIES = [
    "Google","Meta","Apple","Amazon","Microsoft","Netflix","Spotify","Airbnb",
    "Stripe","Shopify","Atlassian","Slack","Zoom","Uber","Lyft","Twitter",
    "Salesforce","HubSpot","Zendesk","Twilio","Datadog","Snowflake","MongoDB",
    "TechStart Ltd","DataFlow Inc","CloudSystems","NexGen Solutions","ByteCore",
    "Accenture","Deloitte","McKinsey","PwC","KPMG","BCG","EY","Goldman Sachs",
    "JPMorgan","Barclays","HSBC","Revolut","Wise","N26","Klarna",
]
FR_COMPANIES = [
    "Capgemini","Thales","Dassault Systèmes","Atos","Sopra Steria","Ubisoft",
    "BNP Paribas","Société Générale","AXA","Crédit Agricole","Natixis","BPCE",
    "L'Oréal","LVMH","Michelin","Renault","PSA Groupe","Airbus","Safran",
    "Orange","SFR","Bouygues","Engie","TotalEnergies","Sanofi","Danone",
    "InVivo Group","Murex","Criteo","OVHcloud","Meero","Contentsquare",
]

EN_CITIES   = ["London","New York","San Francisco","Toronto","Berlin","Amsterdam",
               "Sydney","Singapore","Dublin","Austin","Seattle","Boston","Chicago"]
FR_CITIES   = ["Paris","Lyon","Marseille","Toulouse","Bordeaux","Nantes","Strasbourg",
               "Lille","Rennes","Montpellier","Nice","Grenoble","Rouen"]

EN_SCHOOLS  = ["MIT","Stanford University","Harvard University","University of London",
               "University of Toronto","ETH Zurich","TU Berlin","Carnegie Mellon",
               "Imperial College London","University of Edinburgh","McGill University"]
FR_SCHOOLS  = ["École Polytechnique","HEC Paris","Sciences Po","ENSAE","Centrale Paris",
               "INSA Lyon","Université Paris-Saclay","Sorbonne Université",
               "Université de Lyon","EDHEC","ESSEC","EM Lyon","SKEMA"]

EN_DEGREES  = ["BSc Computer Science","MSc Data Science","MBA","BEng Software Engineering",
               "BSc Mathematics","MSc Artificial Intelligence","BA Economics",
               "BSc Information Systems","MSc Finance","BBA Marketing"]
FR_DEGREES  = ["Licence Informatique","Master Data Science","MBA","Diplôme d'Ingénieur",
               "Master Finance","Licence Économie","Master Marketing","BTS Informatique",
               "Master RH","Licence Mathématiques"]

EN_SUMMARY_TPLS = [
    "{seniority} {title} with {years} years of experience in {industry}. Passionate about delivering high-quality results and working in collaborative environments.",
    "Results-driven {title} with {years}+ years of expertise in {industry}. Track record of delivering impactful solutions and leading cross-functional teams.",
    "Experienced {title} specialising in {industry} with {years} years of industry experience. Strong background in problem-solving and stakeholder management.",
]
FR_SUMMARY_TPLS = [
    "{title} {seniority} avec {years} ans d'expérience dans le domaine {industry}. Passionné(e) par l'innovation et le travail en équipe.",
    "Professionnel(le) expérimenté(e) en {industry} avec {years} ans d'expérience. Reconnu(e) pour ma capacité à relever des défis complexes.",
    "{title} dynamique avec {years} années d'expérience en {industry}. Orienté(e) résultats et doté(e) d'excellentes compétences relationnelles.",
]


# ── PDF builder ───────────────────────────────────────────────────────────────

def _line(pdf: FPDF, label: str, value: str, bold_label: bool = True) -> None:
    if bold_label:
        pdf.set_font("Helvetica", "B", 9)
        pdf.cell(30, 5, label, ln=False)
        pdf.set_font("Helvetica", "", 9)
    pdf.multi_cell(0, 5, value)


def make_cv(idx: int, french: bool) -> None:
    industry_name = random.choice(list(INDUSTRIES))
    industry = INDUSTRIES[industry_name]
    seniority = random.choice(SENIORITY)
    title = random.choice(industry["titles"])
    years = {"Junior": random.randint(1, 3), "Mid": random.randint(3, 6),
             "Senior": random.randint(6, 12), "Lead": random.randint(8, 18)}[seniority]
    n_skills = random.randint(8, 16)
    skills = random.sample(industry["skills"], min(n_skills, len(industry["skills"])))

    if french:
        first = random.choice(FR_FIRST)
        last  = random.choice(FR_LAST)
        city  = random.choice(FR_CITIES)
        school = random.choice(FR_SCHOOLS)
        degree = random.choice(FR_DEGREES)
        companies = FR_COMPANIES
        summary_tpl = random.choice(FR_SUMMARY_TPLS)
        exp_label   = "Expérience professionnelle"
        edu_label   = "Formation"
        skills_label = "Compétences"
        summary_label = "Profil"
        present_word = "Présent"
        at_word      = " - "
    else:
        first = random.choice(EN_FIRST)
        last  = random.choice(EN_LAST)
        city  = random.choice(EN_CITIES)
        school = random.choice(EN_SCHOOLS)
        degree = random.choice(EN_DEGREES)
        companies = EN_COMPANIES
        summary_tpl = random.choice(EN_SUMMARY_TPLS)
        exp_label   = "Experience"
        edu_label   = "Education"
        skills_label = "Skills"
        summary_label = "Summary"
        present_word = "Present"
        at_word      = " at "

    summary = summary_tpl.format(
        seniority=seniority, title=title, years=years, industry=industry_name
    )

    # Build work history (2-4 jobs, most recent first)
    n_jobs = random.randint(2, 4)
    end_year = 2024
    jobs: list[dict] = []
    for _ in range(n_jobs):
        duration = random.randint(1, 4)
        start_year = end_year - duration
        job_title_local = random.choice(industry["titles"])
        company = random.choice(companies)
        jobs.append({
            "title": job_title_local,
            "company": company,
            "start": start_year,
            "end": end_year if _ > 0 else None,   # None = present
        })
        end_year = start_year - random.randint(0, 1)

    # ── Build PDF ──
    pdf = FPDF(format="A4")
    pdf.add_page()
    pdf.set_margins(20, 20, 20)

    # Name header
    pdf.set_font("Helvetica", "B", 18)
    pdf.cell(0, 10, f"{first} {last}", ln=True)
    pdf.set_font("Helvetica", "", 10)
    pdf.set_text_color(80, 80, 80)
    pdf.cell(0, 5, f"{title} | {city} | {first.lower()}.{last.lower()}@email.com", ln=True)
    pdf.set_text_color(0, 0, 0)
    pdf.ln(4)

    # Summary
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 6, summary_label, ln=True)
    pdf.set_draw_color(200, 200, 200)
    pdf.line(20, pdf.get_y(), 190, pdf.get_y())
    pdf.ln(2)
    pdf.set_font("Helvetica", "", 9)
    pdf.multi_cell(0, 5, summary)
    pdf.ln(4)

    # Experience
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 6, exp_label, ln=True)
    pdf.line(20, pdf.get_y(), 190, pdf.get_y())
    pdf.ln(2)
    for job in jobs:
        end_str = str(job["end"]) if job["end"] else present_word
        period = f"{job['start']} - {end_str}"
        pdf.set_font("Helvetica", "B", 9)
        pdf.cell(0, 5, f"{job['title']}{at_word}{job['company']}", ln=True)
        pdf.set_font("Helvetica", "I", 8)
        pdf.set_text_color(100, 100, 100)
        pdf.cell(0, 4, period, ln=True)
        pdf.set_text_color(0, 0, 0)
        pdf.set_font("Helvetica", "", 9)
        bullets = [
            f"Contributed to key projects in {industry_name.lower()}.",
            f"Collaborated with cross-functional teams to deliver results.",
            f"Improved processes and reduced turnaround time by {random.randint(10,40)}%.",
        ]
        for b in bullets[:random.randint(2, 3)]:
            pdf.set_x(pdf.l_margin)
            pdf.multi_cell(0, 4, f"- {b}")
        pdf.ln(2)

    # Education
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 6, edu_label, ln=True)
    pdf.line(20, pdf.get_y(), 190, pdf.get_y())
    pdf.ln(2)
    pdf.set_font("Helvetica", "B", 9)
    pdf.cell(0, 5, degree, ln=True)
    pdf.set_font("Helvetica", "", 9)
    grad_year = jobs[-1]["start"] - random.randint(0, 2)
    pdf.cell(0, 4, f"{school}, {grad_year}", ln=True)
    pdf.ln(4)

    # Skills
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 6, skills_label, ln=True)
    pdf.line(20, pdf.get_y(), 190, pdf.get_y())
    pdf.ln(2)
    pdf.set_font("Helvetica", "", 9)
    pdf.multi_cell(0, 5, " | ".join(skills))

    lang = "fr" if french else "en"
    slug = f"{last.lower()}_{first.lower()}"
    pdf.output(str(OUT_DIR / f"cv_{idx:03d}_{lang}_{slug}.pdf"))


# ── Main ──────────────────────────────────────────────────────────────────────

def main() -> None:
    total = 100
    n_french = 30   # 30% French, 70% English
    indices = list(range(1, total + 1))
    random.shuffle(indices)
    french_set = set(indices[:n_french])

    for i in range(1, total + 1):
        make_cv(i, french=(i in french_set))
        if i % 10 == 0:
            print(f"  {i}/{total}")

    print(f"\nDone — {total} CVs written to {OUT_DIR}/")


if __name__ == "__main__":
    main()
