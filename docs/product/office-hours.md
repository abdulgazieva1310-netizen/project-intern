# Office Hours — InternRadar product validation

Status: Office Hours discovery record finalized with unvalidated assumptions and follow-up work open. Branch: `docs/gstack-validation`. This is the Office Hours discovery record for GitHub issue #40; later decisions are identified below without changing the historical discovery record.

## Decision and next validation action

The owner chose an interview-first approach. The four-person team intends to complete five candidate interviews by December 14, 2026 and all 15 by December 15, 2026, using The Mom Test methodology. The alternative discussed was conducting interviews alongside a manually curated vacancy and assessment pilot. The team will use interview findings to inform lightweight validation. The owner subsequently confirmed that the team will deliver a single functional MVP without building a separate pilot application. Interviews and subsequent validation activities are pending.

The owner confirmed the premises below. During Office Hours, ATS API integration was proposed as part of the intended vacancy collection strategy for later review. The subsequent CEO Review retained ATS aggregation in the planned MVP; Engineering Review recorded provider feasibility and application delivery as unresolved. See `docs/product/ceo-review.md` and `docs/product/eng-review.md`.

## Existing product decisions

- The current MVP specification defines employer-submitted vacancies and vacancies entered manually by administrators as the initial sources. It places automated vacancy aggregation from company sites and job boards in later releases. See `_docs/plan.md`, sections 6 and 16.
- The specified MVP journey covers vacancy discovery, applying with a CV, application tracking, employer updates, and interview scheduling. Candidates can browse, register, and apply for free. Payment processing and monetization are deferred.

## Evidence and current status

- The product owner reports that InternRadar is pre-launch and no functional application is available to users. No one has used or paid for the product.
- The team has conducted no direct customer interviews with students or recent graduates. Candidate problems, demand, differentiation, and willingness to pay remain unvalidated. An earlier example of a candidate uploading a CV was subsequently clarified as an assumption, not a firsthand account.
- The product owner described their own job search. They found a junior frontend vacancy on HeadHunter, compared its requirements with their skills, and chose not to apply because they felt their CV lacked relevant professional experience and frontend projects. Uncertain whether their skills or unfinished degree were sufficient, they paused active applications and continued learning and building projects. This is one firsthand account, not evidence of broader demand. The owner also observed that many junior listings requested one to three years of experience; the prevalence has not been measured.

## Discovery hypotheses and interview plan

- Students and recent IT graduates in Kazakhstan may struggle to find suitable first internships or junior positions because vacancies are scattered, some entry-level roles require experience, and candidates are unsure whether their skills and CVs meet requirements.
- The proposed first 15 interviews comprise 10 third- or fourth-year IT students and five IT graduates from the last 12 months, initially in Almaty. Participants should have actively searched for an internship or junior IT role in the past six months.
- The owner confirmed that the planned initial pilot geography is all of Kazakhstan, not a single city. The Almaty focus above describes initial interview recruitment, not a geographic limit on the pilot.
- The team plans to use personal contacts, university acquaintances, Instagram, Threads, Telegram, and LinkedIn to recruit. Four team members aim to complete five student interviews by December 14, 2026, and all 15 by December 15, 2026. These are targets, not completed interviews.
- HeadHunter, LinkedIn, and Telegram channels are hypothesized alternatives. The team hypothesizes that consolidated listings and AI-assisted fit and resume guidance could make searches more efficient and personalized. These claims await candidate evidence.
- The owner envisions a two-sided platform for Kazakhstan. Employers would publish vacancies, review and assess applicants, and invite suitable candidates to interviews. The first proposed employer interviewees are IT recruiters and HR specialists involved in screening and hiring interns and junior developers. No employer interviews have been conducted.
- A trustworthy assessment, in the owner's view, would connect each conclusion to specific CV evidence and vacancy requirements, identify demonstrated skills and gaps, distinguish mandatory from preferred qualifications when the listing supports it, and explain the significance of experience and degree requirements. A generic match score alone would not establish trust.
- For employer value, the proposed evidence is recruiters testing assessments against real CVs and finding them useful for identifying relevant applicants, understanding qualifications, and reducing initial screening time. Employers actually using assessments to shortlist or invite candidates would be a stronger signal. No such testing or use has occurred.

## Premises to test

1. Finding relevant roles and judging suitability consume enough candidate time and effort to warrant a new service. The owner's experience illustrates the problem for one person; its frequency and severity are unknown.
2. Consolidation and grounded assessment offer value beyond candidates' current search and manual comparison. HeadHunter, LinkedIn, and Telegram are assumed alternatives; actual usage and differentiation need interviews.
3. Employers will contribute vacancies and benefit from assessments. Their current workflows, hiring needs, trust, and participation are unknown.
4. A two-sided platform, AI assessment, and automated sources may be more than the minimum needed to test the candidate problem. Their priority and feasibility remain open for later review.

## Business model and willingness to pay

The current plan keeps candidate browsing, registration, and applications free and defers employer payments. Potential later models include paid listings, promotion, subscriptions, or pay per vacancy. No employer pricing, commitment, or willingness-to-pay evidence has been established. Employer interviews and a separately designed price or commitment test are needed before treating any model as validated.

## Finding: vacancy supply and ATS integration

The product owner proposes combining ATS API integrations, direct employer submissions, and administrator curation to address the initial shortage of vacancies. ATS API collection would depend on availability and usage permissions. The repository's current MVP source list does not explicitly include ATS API integrations. The broader vision mentions company career pages, job-board APIs, and authorized scraping, while automated aggregation is assigned to later releases. A search of existing GitHub issue titles and descriptions found no explicit ATS integration issue.

Cold-start risk: if employer participation and administrator curation produce too few relevant vacancies, candidates may not receive the proposed benefit of a consolidated search. This is an unvalidated risk, not a measured result.

### Intended scope change — status at Office Hours

- **Previous scope:** employer submissions and manual administrator entry for MVP vacancy supply, with automated aggregation in later releases.
- **Proposed scope:** add ATS API collection as a third initial source, subject to provider availability, permissions, and feasibility, while retaining direct submissions and administrator curation.
- **Rationale:** test whether a hybrid supply can provide relevant vacancies before a direct employer network is established.
- **Approval status at Office Hours:** the owner confirmed ATS integration as intended strategy, with MVP scope and feasibility referred to later reviews. Subsequently the owner retained ATS aggregation in the planned MVP during CEO Review; provider feasibility and delivery remain unresolved in Engineering Review. The existing MVP specification has not been changed.

## Observable pilot success and decision point

- **Candidates:** observe eligible candidates independently identify a relevant opportunity, assess their fit using vacancy and CV evidence, and make an informed decision about applying. Record completion, time and uncertainty compared with their existing approach.
- **Employers:** observe recruiters review relevant applicants using the assessment and record whether they shortlist or invite anyone, the screening time, and cases where relevant candidates are missed.
- These are proposed observable outcomes, not results or approved numerical thresholds. No minimum participant count, improvement threshold, employer interview quota, or continue/change deadline has been agreed. These remain to be set before interpreting pilot results. The later owner decision is conditional on resolving the identified implementation blockers; it does not claim validation or launch readiness has already been achieved.
- **Continue/change test:** pending owner agreement on the above thresholds and decision date. The planned 15 interviews by December 15 are a research commitment, not evidence that the product has succeeded.

## Open questions and next steps

- Validate candidates' actual search workflows, pain, time spent, and alternatives in the planned interviews.
- Validate employer participation and willingness to pay, along with the availability and permitted use of relevant ATS APIs.
- Establish observable success criteria for both candidates and employers and decide how results will affect pilot scope.
- Follow up the CEO-approved ATS scope and Engineering Review delivery blocker in #60; provider and employer selection remain pending.
- Interview IT recruiters and HR specialists about their last junior hiring process, screening effort, vacancy distribution, and whether they would participate in a pilot. The number of employer interviews and recruitment dates have not been set.
- Record results against the planned candidate interview targets. Agree on measurable candidate and employer pilot success thresholds, a decision date, and a falsifiable continue-or-change criterion before interpreting pilot results; none has been agreed yet.

## Stage acceptance check

- First candidate segment and pilot geography: the first interview cohort is recruited initially in Almaty; the owner confirmed the planned pilot geography is all of Kazakhstan. The candidate segment is defined above; final pilot participant selection remains open.
- Initial vacancy sources: current specification and later CEO-approved ATS direction are documented; technical feasibility remains pending in #60.
- Evidence and untested assumptions: documented above. No customer interview or product-use evidence is claimed.
- Observable success criteria: candidate and employer outcomes are identified. Numerical thresholds and a continue/change decision date remain unresolved.
- Decisions and scope changes: the Office Hours proposal and the later CEO-approved ATS direction are recorded above. The existing MVP specification has not been edited.
