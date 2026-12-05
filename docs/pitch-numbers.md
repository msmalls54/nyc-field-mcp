# Kenny: market size and pitch numbers

Prepared December 5, 2026. USD throughout. Published market estimates, proposed prices and modeled revenue are separate below.

## Numbers to use in the demo

| Number | What it means | Evidence / status |
| --- | --- | --- |
| **$2.8B annually** | Investment managers' estimated global alternative-data spending in **2025** | Neudata estimate, published February 25, 2026. This is the most directly relevant existing buyer spend pool, not Kenny revenue. |
| **$6.3B–$12B** | Range of published estimates for the **broader global alternative-data industry in 2025** | Credence: $6.32B. IMARC: $12B. Definitions and methods differ. These are separate estimates, not a statistical confidence interval. |
| **$25 per accepted assignment** | Initial price hypothesis for commissioning fieldwork | Illustrative customer price from Kenny's product model. Includes runner compensation, collection and review. Not validated willingness to pay or a profit margin. |
| **$99 per desk/month** | Proposed hosted MCP access, including up to 1,000 public-camera/station lookups | Illustrative subscription price, not current paid ARR. |
| **$49 per desk/snapshot** | Proposed price for an existing venue-wait dataset snapshot | Illustrative product price, subject to contributors' permissions. Not a claim of exclusive rights to the public MSG historical attendance sources. |
| **3,156 event records** | Historical MSG game, concert and tournament-session records collected for the demo | 2,543 NBA games, 484 college games/sessions and 129 individual concerts. 510 attendance figures are unknown. |
| **148 separate concert reports** | Additional multi-show totals | Kept separate to avoid inventing per-night attendance or double-counting overlapping records. |

## A short pitch

> Investment managers spent an estimated $2.8 billion on alternative data in 2025. Kenny lets a research agent request physical-world evidence through an MCP: inspect a public camera, check local context, or commission a runner's timestamped photo or video. Our starting pricing hypothesis is $25 per accepted field assignment, alongside subscription access and licensed dataset snapshots.

The opportunity we are testing is fast, verifiable observations at specific places and times. We have not yet established a standalone TAM for smartphone field-evidence collection or proven recurring customer demand.

## Bottom-up opportunity scenarios

Assumptions: one paid observation per location per month, 12 months per year, $25 customer price per accepted observation.

| Paid monitored locations | Observations per year | Annual gross customer billings |
| ---: | ---: | ---: |
| 10,000 | 120,000 | **$3M** |
| 100,000 | 1,200,000 | **$30M** |
| 1,000,000 | 12,000,000 | **$300M** |

Formula: locations × 12 observations/year × $25. These are scenarios, not measured TAM, contracted demand, forecasts or ARR. Gross billings include contributor payments and delivery costs; retained revenue and profit would be lower. The number of locations buyers would actually commission is unvalidated. Do not add these scenarios to the broader industry estimates.

## Competitive price anchors

| Provider | Published benchmark | Correct interpretation |
| --- | --- | --- |
| iVueit | Basic exterior audits **from $25** | Customer-facing starting price; scope and location change the cost. |
| Field Agent | Location jobs generally pay **$3–$20** | Contributor earnings per accepted job, not the customer's total price. |
| SkyFi | Existing images **from $15**; new imagery **from $200** | Starting order prices with minimum areas and sensor/resolution conditions. |

## Sources

- [Neudata: 2025 investment-manager spend estimated at $2.8B](https://www.prnewswire.com/news-releases/ai-adoption-is-rising-but-alt-data-vendor-spend-hasnt-neudata-report-finds-302695960.html)
- [Credence Research: broader 2025 market estimated at $6.32B](https://www.prnewswire.com/news-releases/alternative-data-market-to-reach-usd-40-35-billion-by-2035-as-ai-developers-and-corporations-expand-data-buying-credence-research-finds-302915879.html)
- [IMARC: broader 2025 market estimated at $12B](https://www.imarcgroup.com/alternative-data-market)
- [iVueit customer pricing](https://ivueit.com/client-portal/vue-engine/)
- [Field Agent contributor pay](https://play.google.com/store/apps/details?id=net.fieldagent)
- [SkyFi starting prices and minimum order areas](https://skyfisupport.zendesk.com/hc/en-us/articles/53816475914388-How-does-your-pricing-work)
- [Kenny product pricing hypotheses](../README.md#how-kenny-can-earn-revenue)
- [MSG dataset counts and provenance](../demo/msg-attendance/msg_attendance.json)

Machine-readable values and scenario inputs: [demo/pitch-numbers.json](../demo/pitch-numbers.json).
