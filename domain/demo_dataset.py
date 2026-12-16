"""Synthetic Kazakhstan IT demo dataset for CV ranking and AI assessment (#162).

All records use the RFC 2606 reserved `.invalid` domain (`demo.internradar.invalid`)
and are marked as demo data so they stay isolated from real production listings and
administrator analytics.
"""

from decimal import Decimal

from domain.models import Company, Vacancy

DEMO_DOMAIN = "demo.internradar.invalid"
DEMO_TITLE_PREFIX = "[Demo] "
DEMO_DESCRIPTION_NOTICE = (
    "Demo vacancy (synthetic dataset for InternRadar CV ranking and AI assessment; "
    "not an active job opening)."
)


DEMO_COMPANIES = (
    {
        "slug": "steppepay",
        "employer_email": f"demo-employer-steppepay@{DEMO_DOMAIN}",
        "name": "SteppePay Fintech (Demo)",
        "description": (
            "Synthetic demo employer representing a Kazakhstan payments and digital "
            "banking platform used to demonstrate InternRadar CV ranking."
        ),
        "industry": "Fintech",
        "website": f"https://steppepay.{DEMO_DOMAIN}",
        "size": Company.Size.LARGE_201_500,
        "headquarters_city": "Almaty",
        "headquarters_country": "Kazakhstan",
        "locations": [
            {"city": "Almaty", "country": "Kazakhstan"},
            {"city": "Astana", "country": "Kazakhstan"},
        ],
    },
    {
        "slug": "qazaqcloud",
        "employer_email": f"demo-employer-qazaqcloud@{DEMO_DOMAIN}",
        "name": "QazaqCloud GovTech (Demo)",
        "description": (
            "Synthetic demo employer building digital public services and enterprise "
            "cloud portals in Astana."
        ),
        "industry": "GovTech",
        "website": f"https://qazaqcloud.{DEMO_DOMAIN}",
        "size": Company.Size.MEDIUM_51_200,
        "headquarters_city": "Astana",
        "headquarters_country": "Kazakhstan",
        "locations": [{"city": "Astana", "country": "Kazakhstan"}],
    },
    {
        "slug": "nomadmart",
        "employer_email": f"demo-employer-nomadmart@{DEMO_DOMAIN}",
        "name": "NomadMart Commerce (Demo)",
        "description": (
            "Synthetic demo employer representing a Kazakhstan e-commerce and "
            "fulfillment marketplace."
        ),
        "industry": "E-commerce",
        "website": f"https://nomadmart.{DEMO_DOMAIN}",
        "size": Company.Size.LARGE_501_1000,
        "headquarters_city": "Almaty",
        "headquarters_country": "Kazakhstan",
        "locations": [
            {"city": "Almaty", "country": "Kazakhstan"},
            {"city": "Shymkent", "country": "Kazakhstan"},
        ],
    },
    {
        "slug": "silkroute",
        "employer_email": f"demo-employer-silkroute@{DEMO_DOMAIN}",
        "name": "SilkRoute Telecom Labs (Demo)",
        "description": (
            "Synthetic demo employer building telecom billing, QA automation, and "
            "network operations tooling across southern Kazakhstan."
        ),
        "industry": "Telecom",
        "website": f"https://silkroute.{DEMO_DOMAIN}",
        "size": Company.Size.LARGE_201_500,
        "headquarters_city": "Shymkent",
        "headquarters_country": "Kazakhstan",
        "locations": [
            {"city": "Shymkent", "country": "Kazakhstan"},
            {"city": "Almaty", "country": "Kazakhstan"},
        ],
    },
    {
        "slug": "saryarka-ai",
        "employer_email": f"demo-employer-saryarka-ai@{DEMO_DOMAIN}",
        "name": "Saryarka AI Lab (Demo)",
        "description": (
            "Synthetic demo employer focused on Kazakh/Russian NLP search, data "
            "pipelines, and applied machine learning in Astana."
        ),
        "industry": "AI & Data",
        "website": f"https://saryarka-ai.{DEMO_DOMAIN}",
        "size": Company.Size.SMALL_11_50,
        "headquarters_city": "Astana",
        "headquarters_country": "Kazakhstan",
        "locations": [{"city": "Astana", "country": "Kazakhstan"}],
    },
    {
        "slug": "karaganda-mobility",
        "employer_email": f"demo-employer-karaganda-mobility@{DEMO_DOMAIN}",
        "name": "Karaganda Mobility Tech (Demo)",
        "description": (
            "Synthetic demo employer building mobile courier apps and logistics "
            "telemetry software."
        ),
        "industry": "Logistics & Mobility",
        "website": f"https://karaganda-mobility.{DEMO_DOMAIN}",
        "size": Company.Size.MEDIUM_51_200,
        "headquarters_city": "Karaganda",
        "headquarters_country": "Kazakhstan",
        "locations": [{"city": "Karaganda", "country": "Kazakhstan"}],
    },
)


DEMO_VACANCIES = (
    {
        "company_slug": "steppepay",
        "title": f"{DEMO_TITLE_PREFIX}Backend Python Intern — Payments API",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Join the payments platform team in Almaty to build internal REST endpoints, "
            "write PostgreSQL migrations, and add automated tests with senior mentors. "
            "Required: Python, Django, PostgreSQL, SQL, and Git fundamentals. "
            "Preferred: Docker basics and experience with REST API testing."
        ),
        "opportunity_type": Vacancy.OpportunityType.INTERNSHIP,
        "required_skills": ["Python", "Django", "PostgreSQL", "SQL", "Git", "Docker"],
        "experience_required": False,
        "salary_min": Decimal("220000.00"),
        "salary_max": Decimal("300000.00"),
        "salary_currency": "KZT",
        "city": "Almaty",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.HYBRID,
        "employment_type": Vacancy.EmploymentType.FULL_TIME,
        "deadline_days": 30,
        "english_requirement": Vacancy.EnglishRequirement.INTERMEDIATE,
        "position_count": 2,
    },
    {
        "company_slug": "steppepay",
        "title": f"{DEMO_TITLE_PREFIX}Junior Backend Go Developer — Core Banking",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Develop low-latency settlement microservices and transaction ledgers for "
            "Kazakhstan card rails. "
            "Required: Go, PostgreSQL, Docker, REST API design, and Linux command-line skills, "
            "plus at least 1 year of commercial or production internship experience. "
            "Preferred: Kubernetes deployment experience and observability tooling."
        ),
        "opportunity_type": Vacancy.OpportunityType.JUNIOR,
        "required_skills": ["Go", "PostgreSQL", "Docker", "Kubernetes", "REST API", "Linux"],
        "experience_required": True,
        "salary_min": Decimal("450000.00"),
        "salary_max": Decimal("620000.00"),
        "salary_currency": "KZT",
        "city": "Almaty",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.ONSITE,
        "employment_type": Vacancy.EmploymentType.FULL_TIME,
        "deadline_days": 35,
        "english_requirement": Vacancy.EnglishRequirement.INTERMEDIATE,
        "position_count": 1,
    },
    {
        "company_slug": "steppepay",
        "title": f"{DEMO_TITLE_PREFIX}Frontend React Intern — Merchant Portal",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Build responsive onboarding screens and payout tables for small-business "
            "merchants in Kazakhstan. "
            "Required: TypeScript, React, HTML, CSS, and Git workflow fundamentals. "
            "Preferred: REST API integration and accessible UI patterns."
        ),
        "opportunity_type": Vacancy.OpportunityType.INTERNSHIP,
        "required_skills": ["TypeScript", "React", "HTML", "CSS", "Git", "REST API"],
        "experience_required": False,
        "salary_min": Decimal("180000.00"),
        "salary_max": Decimal("250000.00"),
        "salary_currency": "KZT",
        "city": "Almaty",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.HYBRID,
        "employment_type": Vacancy.EmploymentType.PART_TIME,
        "deadline_days": 28,
        "english_requirement": Vacancy.EnglishRequirement.BASIC,
        "position_count": 2,
    },
    {
        "company_slug": "qazaqcloud",
        "title": f"{DEMO_TITLE_PREFIX}Junior Frontend TypeScript Engineer — Citizen Portal",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Maintain high-traffic citizen self-service forms and component libraries "
            "in Astana. "
            "Required: TypeScript, React, JavaScript, CSS, and Git, with prior project or "
            "internship delivery experience. "
            "Preferred: Playwright end-to-end testing and WCAG accessibility auditing."
        ),
        "opportunity_type": Vacancy.OpportunityType.JUNIOR,
        "required_skills": ["TypeScript", "React", "JavaScript", "CSS", "Playwright", "Git"],
        "experience_required": True,
        "salary_min": Decimal("380000.00"),
        "salary_max": Decimal("520000.00"),
        "salary_currency": "KZT",
        "city": "Astana",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.ONSITE,
        "employment_type": Vacancy.EmploymentType.FULL_TIME,
        "deadline_days": 40,
        "english_requirement": Vacancy.EnglishRequirement.INTERMEDIATE,
        "position_count": 2,
    },
    {
        "company_slug": "nomadmart",
        "title": f"{DEMO_TITLE_PREFIX}Full-Stack JavaScript Trainee — Marketplace Platform",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Rotate across storefront and seller catalog teams during a structured "
            "6-month paid trainee program in Almaty. "
            "Required: JavaScript, TypeScript, React, Node.js, SQL, and Git. "
            "Preferred: familiarity with automated unit testing."
        ),
        "opportunity_type": Vacancy.OpportunityType.TRAINEE,
        "required_skills": ["JavaScript", "TypeScript", "React", "Node.js", "SQL", "Git"],
        "experience_required": False,
        "salary_min": Decimal("260000.00"),
        "salary_max": Decimal("340000.00"),
        "salary_currency": "KZT",
        "city": "Almaty",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.HYBRID,
        "employment_type": Vacancy.EmploymentType.FULL_TIME,
        "deadline_days": 45,
        "english_requirement": Vacancy.EnglishRequirement.INTERMEDIATE,
        "position_count": 3,
    },
    {
        "company_slug": "qazaqcloud",
        "title": f"{DEMO_TITLE_PREFIX}QA Automation Intern — Web & API Testing",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Write browser regression checks and API contract tests for public portal "
            "releases. "
            "Required: Python, Playwright, SQL, Git, and REST API fundamentals. "
            "Preferred: Linux terminal basics and CI pipeline familiarity."
        ),
        "opportunity_type": Vacancy.OpportunityType.INTERNSHIP,
        "required_skills": ["Python", "Playwright", "SQL", "Git", "REST API", "Linux"],
        "experience_required": False,
        "salary_min": Decimal("200000.00"),
        "salary_max": Decimal("280000.00"),
        "salary_currency": "KZT",
        "city": "Astana",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.REMOTE,
        "employment_type": Vacancy.EmploymentType.FULL_TIME,
        "deadline_days": 25,
        "english_requirement": Vacancy.EnglishRequirement.BASIC,
        "position_count": 2,
    },
    {
        "company_slug": "silkroute",
        "title": f"{DEMO_TITLE_PREFIX}Junior Manual & API QA Engineer — Telecom Billing",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Validate tariff calculations, billing APIs, and release checklists for "
            "subscriber services in Shymkent. "
            "Required: SQL, Postman, REST API testing, and Git, with prior QA internship "
            "or junior testing experience. "
            "Preferred: Linux log inspection and basic test scripting."
        ),
        "opportunity_type": Vacancy.OpportunityType.JUNIOR,
        "required_skills": ["SQL", "Postman", "REST API", "Git", "Linux"],
        "experience_required": True,
        "salary_min": Decimal("320000.00"),
        "salary_max": Decimal("420000.00"),
        "salary_currency": "KZT",
        "city": "Shymkent",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.ONSITE,
        "employment_type": Vacancy.EmploymentType.FULL_TIME,
        "deadline_days": 32,
        "english_requirement": Vacancy.EnglishRequirement.NONE,
        "position_count": 1,
    },
    {
        "company_slug": "nomadmart",
        "title": f"{DEMO_TITLE_PREFIX}Data Analyst Intern — Retail & Fulfillment",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Analyze order conversion funnels, delivery SLAs, and category retention "
            "for Kazakhstan e-commerce operations. "
            "Required: SQL, Python, Excel, and Pandas for exploratory analysis. "
            "Preferred: Power BI dashboarding and cohort reporting."
        ),
        "opportunity_type": Vacancy.OpportunityType.INTERNSHIP,
        "required_skills": ["SQL", "Python", "Excel", "Power BI", "Pandas"],
        "experience_required": False,
        "salary_min": Decimal("190000.00"),
        "salary_max": Decimal("260000.00"),
        "salary_currency": "KZT",
        "city": "Almaty",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.HYBRID,
        "employment_type": Vacancy.EmploymentType.PART_TIME,
        "deadline_days": 27,
        "english_requirement": Vacancy.EnglishRequirement.BASIC,
        "position_count": 2,
    },
    {
        "company_slug": "saryarka-ai",
        "title": f"{DEMO_TITLE_PREFIX}Junior Data Engineer — Analytics Warehouse",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Build and monitor scheduled ETL pipelines feeding analytics marts and "
            "search indexes. "
            "Required: Python, SQL, PostgreSQL, Airflow, Docker, and Linux, plus prior "
            "data engineering internship or junior project experience. "
            "Preferred: query tuning and data quality testing."
        ),
        "opportunity_type": Vacancy.OpportunityType.JUNIOR,
        "required_skills": ["Python", "SQL", "PostgreSQL", "Airflow", "Docker", "Linux"],
        "experience_required": True,
        "salary_min": Decimal("480000.00"),
        "salary_max": Decimal("650000.00"),
        "salary_currency": "KZT",
        "city": "Astana",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.REMOTE,
        "employment_type": Vacancy.EmploymentType.FULL_TIME,
        "deadline_days": 42,
        "english_requirement": Vacancy.EnglishRequirement.ADVANCED,
        "position_count": 1,
    },
    {
        "company_slug": "saryarka-ai",
        "title": f"{DEMO_TITLE_PREFIX}ML / AI Engineering Intern — NLP & Search",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Assist researchers with Kazakh/Russian text preprocessing, evaluation "
            "benchmarks, and lightweight inference services. "
            "Required: Python, PyTorch, Pandas, SQL, and Git. "
            "Preferred: Docker containerization and reproducible experiment tracking."
        ),
        "opportunity_type": Vacancy.OpportunityType.INTERNSHIP,
        "required_skills": ["Python", "PyTorch", "Pandas", "SQL", "Docker", "Git"],
        "experience_required": False,
        "salary_min": Decimal("250000.00"),
        "salary_max": Decimal("350000.00"),
        "salary_currency": "KZT",
        "city": "Astana",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.HYBRID,
        "employment_type": Vacancy.EmploymentType.FULL_TIME,
        "deadline_days": 38,
        "english_requirement": Vacancy.EnglishRequirement.ADVANCED,
        "position_count": 2,
    },
    {
        "company_slug": "nomadmart",
        "title": f"{DEMO_TITLE_PREFIX}DevOps / Cloud Trainee — Kubernetes Infrastructure",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Support container deployments, CI pipelines, and infrastructure-as-code "
            "modules with the platform SRE team. "
            "Required: Linux, Docker, Kubernetes, Git, and CI/CD fundamentals. "
            "Preferred: Terraform modules and Prometheus/Grafana dashboards."
        ),
        "opportunity_type": Vacancy.OpportunityType.TRAINEE,
        "required_skills": ["Linux", "Docker", "Kubernetes", "Terraform", "CI/CD", "Git"],
        "experience_required": False,
        "salary_min": Decimal("280000.00"),
        "salary_max": Decimal("380000.00"),
        "salary_currency": "KZT",
        "city": "Almaty",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.REMOTE,
        "employment_type": Vacancy.EmploymentType.FULL_TIME,
        "deadline_days": 50,
        "english_requirement": Vacancy.EnglishRequirement.INTERMEDIATE,
        "position_count": 1,
    },
    {
        "company_slug": "karaganda-mobility",
        "title": f"{DEMO_TITLE_PREFIX}Junior Mobile Developer (Flutter) — Delivery App",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Implement courier route screens, offline state caching, and API sync for "
            "our cross-platform mobile application. "
            "Required: Flutter, Dart, REST API integration, SQL, and Git, with at least "
            "one published app or commercial junior experience. "
            "Preferred: automated widget testing and CI release pipelines."
        ),
        "opportunity_type": Vacancy.OpportunityType.JUNIOR,
        "required_skills": ["Flutter", "Dart", "REST API", "SQL", "Git"],
        "experience_required": True,
        "salary_min": Decimal("400000.00"),
        "salary_max": Decimal("550000.00"),
        "salary_currency": "KZT",
        "city": "Karaganda",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.REMOTE,
        "employment_type": Vacancy.EmploymentType.FULL_TIME,
        "deadline_days": 36,
        "english_requirement": Vacancy.EnglishRequirement.INTERMEDIATE,
        "position_count": 1,
    },
    {
        "company_slug": "qazaqcloud",
        "title": f"{DEMO_TITLE_PREFIX}Junior Java Spring Developer — Enterprise Integrations",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Build reliable Java backend services integrating banking and identity "
            "gateways for enterprise clients in Astana. "
            "Required: Java, Spring Boot, PostgreSQL, SQL, and Git, with prior backend "
            "internship or junior development experience. "
            "Preferred: Docker and message-queue fundamentals."
        ),
        "opportunity_type": Vacancy.OpportunityType.JUNIOR,
        "required_skills": ["Java", "Spring Boot", "PostgreSQL", "SQL", "Docker", "Git"],
        "experience_required": True,
        "salary_min": Decimal("460000.00"),
        "salary_max": Decimal("600000.00"),
        "salary_currency": "KZT",
        "city": "Astana",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.HYBRID,
        "employment_type": Vacancy.EmploymentType.FULL_TIME,
        "deadline_days": 44,
        "english_requirement": Vacancy.EnglishRequirement.INTERMEDIATE,
        "position_count": 2,
    },
    {
        "company_slug": "silkroute",
        "title": f"{DEMO_TITLE_PREFIX}Cybersecurity & SOC Analyst Intern",
        "description": (
            f"{DEMO_DESCRIPTION_NOTICE} "
            "Monitor security alerts, triage suspicious traffic, and help automate "
            "log enrichment scripts in Almaty. "
            "Required: Linux administration basics, Networking fundamentals, Python, and SQL. "
            "Preferred: SIEM alert triage concepts and incident response documentation."
        ),
        "opportunity_type": Vacancy.OpportunityType.INTERNSHIP,
        "required_skills": ["Linux", "Networking", "Python", "SQL", "SIEM"],
        "experience_required": False,
        "salary_min": None,
        "salary_max": None,
        "salary_currency": "",
        "city": "Almaty",
        "country": "Kazakhstan",
        "work_format": Vacancy.WorkFormat.ONSITE,
        "employment_type": Vacancy.EmploymentType.FULL_TIME,
        "deadline_days": 21,
        "english_requirement": Vacancy.EnglishRequirement.INTERMEDIATE,
        "position_count": 1,
    },
)
