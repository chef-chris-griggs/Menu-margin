# Calculator trial attribution

The same-browser **Take this dish into my free trial** journey can send a preset
`trial_campaign` event parameter when both the website and app have analytics
consent. The app requests a campaign over the existing calculator tab connection;
the dish itself is sent independently and never enters analytics. Unknown or
ambiguous links are left unattributed. No attribution payload goes into a URL.
The known label can appear on `signup_start`, `sign_up`, `trial_started` and
`first_recipe_saved`. Only an actual new signup binds it to the account, in this
browser only, for up to 24 hours. The local account key never enters the analytics
payload. First recipe save consumes the association after verified trial activation.
App consent withdrawal removes it.

In GA4, use Admin → Data display → Custom definitions → Create custom dimension.
Name: **Trial campaign**; scope: **Event**; event parameter: `trial_campaign`.
Once registered and report data becomes available, break down event counts for
the four above by this dimension. These are consented browser events, not all
signups and not paid subscriptions. Attribution is unavailable when the user
uses a different browser, goes directly to signup rather than using the dish
handoff, or declines either analytics choice. Older events are not backfilled.

## Partner calculator links

These public links attach a preset label only when all three tags match exactly:

| `utm_source` | `utm_medium` | `utm_campaign` | `trial_campaign` |
| --- | --- | --- | --- |
| `norwich_bid` | `referral` | `norwich_food_week_2027` | `norwich_food_week` |
| `new_anglia_growth_hub` | `referral` | `hospitality_matters_2027` | `suffolk_hospitality_workshop` |
| `nmtf` | `referral` | `young_traders_costing` | `nmtf_young_traders` |

Additional link tags and unknown or repeated attribution values are not forwarded
in the calculator-to-app handoff.
