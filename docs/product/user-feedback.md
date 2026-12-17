# User feedback survey, 17 December 2026

Evidence for [#50](https://github.com/abdulgazieva1310-netizen/project-intern/issues/50). Source: the team's Google Form "InternRadar feedback", exported by @sabinasuleimenn-ss (who ran the survey) as "Form Responses 1" on 17 December 2026. The export itself stays outside the repository because it contains e-mail addresses.

## Who answered

- **22 responses** were submitted between 20:06 and 23:17 on 17 December 2026 (form timestamps, shown in the form owner's time zone, Asia/Almaty, UTC+5).
- **2** responses came from members of the InternRadar team. They are **excluded** from every count below. That leaves **20 external respondents**: 17 students, 2 recent graduates and 1 junior developer.
- The form asked for "the e-mail you registered with on internradar.kz". 18 answers look like e-mail addresses, and 2 do not (a first name and a university URL). We have **not** matched the addresses against production accounts, so 20 is a count of survey respondents, not of verified signups.
- Respondents were recruited through the team's own university and personal networks. The sample is small and friendly, so the scores below are probably higher than a cold audience would give. One respondent typed only "." in the free-text fields; their ratings are counted.

## Results (20 external respondents)

| Question | Answers |
| --- | --- |
| Did you find a relevant vacancy or internship? | Yes 11, Partly 6, No 3 |
| How easy is the site to use? (1 to 5) | 5: 17, 4: 3. Mean **4.85** |
| How likely are you to recommend it to a friend? (0 to 10) | 10: 16, 9: 4. **NPS +100** (20 promoters, 0 passives, 0 detractors) |
| Would you pay for premium features (AI CV review, priority applications)? | Yes 9, Maybe 8, No 3 |
| May we quote your feedback in the project? | Yes, with my name 11; Yes, anonymously 9 |

With the two team members' responses included, the figures are 22 responses and NPS +95 (one 8 is a passive). We report the external figures.

## What people liked

The answers cluster around design and ease of use (8 mentions), search and the vacancy pool (5), and the idea of one place for internships (2). Short quotes, all from respondents who agreed to be quoted, shown without names or e-mails:

- "The design and easy to use"
- "I liked how quickly everything gets done. Everything worked very smoothly!!"
- "I liked the simple design, easy navigation, and the CV matching feature"
- "мне понравилось что есть такой сайт именно по стажировкам" (I liked that there is a site just for internships)

Some long answers spill across columns in the PDF export. The quotes above are rebuilt from that layout, word for word.

## What was missing or got in the way

| Theme | Respondents | What they wrote |
| --- | ---: | --- |
| Not enough vacancies | 3 | "It would be nice to have more vacancies and salary filters"; "то что пока мало вакансий" (there are few vacancies so far); "что мало вакансии" (few vacancies) |
| Sign-up and profile friction | 3 | "auth a little bit inconvenient"; "profile filling is a bit unconvenient"; "That website asks for token when you register" (written in the "liked most" field) |
| Search did not find a keyword | 1 | "I could not find vacancy with keyword "Data"" |
| Salary filter | 1 | part of the first quote above |
| Nothing missing | 13 | "nothing", "everything ok", "nothing got on my way", "Nothing, everything is perfect" and similar (one answer was "-") |
| No answer | 1 | "." |

One excluded team-member response also named "lack of vacancies".

## What this changes

1. **Vacancy supply is the main gap**, and it matches the found-a-vacancy answers: 11 of 20 said Yes, 6 Partly and 3 No. Jooble Kazakhstan listings went live on prod earlier on 17 December (#226, PR #229 and #230). The survey does not tell us whether respondents saw them.
2. **Registration friction.** "Asks for token when you register" pointed at the e-mail verification step: the link opened a page with a token field and a Confirm button. Fixed in #266 / PR #267 (the link now confirms by itself) and shipped to prod 2026-12-17 23:35 Asia/Almaty (18:35 UTC, deploy-prod run 50127105663), 3 h 14 min after the feedback.
3. **Search.** A "Data" keyword search returned nothing for one respondent. This needs a reproduction on prod data before we change search.
4. **Willingness to pay:** 9 of 20 said Yes to premium features and 8 said Maybe. This is stated intent from a friendly sample, not revenue.

These are survey results only. One feedback-to-ship cycle from this survey is complete (item 2). Each other item above needs its own `feedback` issue and fix PR, recorded in [funnel.md](funnel.md), before it counts toward #50.
