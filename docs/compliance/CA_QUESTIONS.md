# Questions for our CA (GST on restaurant bills)

> Opened 30 Nov 2026. These are questions, not conclusions: nothing below is treated as settled law in the product
> until the CA answers. "What we do now" describes the software's current behaviour so the CA can judge it.

## A. Bill (invoice) numbering

**Background.** Until this release every restaurant's bills were numbered `FY<yy>-<seq>`, where `<yy>` was the
*calendar* year. The counter restarted on 1 January, not on 1 April.
- Bills issued 1 Jan – 31 Mar 2026 (FY 2025-26) started a new `FY26-` series while that financial year had begun
  with `FY25-`.
- The `FY26-` series then carried on past 1 April 2026 into FY 2026-27 without restarting.
- No bill number has ever been issued twice by the same restaurant (a database rule forbids it).

**What we do now (from this release).**
- 1 Jan – 31 Mar 2027: the `FY26-` series keeps counting, with no reset.
- From 1 April 2027: each financial year gets its own series per restaurant, `FY27-28/00001`, restarting every
  1 April (IST).
- Issued bills are never renumbered.

1. For FY 2025-26, restaurants affected by the 1 January 2026 restart have two series in one financial year
   (`FY25-…` and `FY26-…`), and the same sequence numbers appear in both, e.g. `FY25-00012` and `FY26-00012`.
   Is that acceptable as "multiple series", given each full number is still unique? Does it need any correction or
   disclosure, for example listing both series in GSTR-1 Table 13 (documents issued)? We intend **not** to change
   any issued bill. Please confirm.
2. For FY 2026-27, the `FY26-` series started in FY 2025-26 and continues through FY 2026-27 without restarting
   on 1 April 2026. Is a series that spans two financial years acceptable under Rule 46(b) ("consecutive serial
   number … unique for a financial year"), since no number repeats? Or should FY 2026-27 have restarted?
3. Is the new format `FY27-28/00001` acceptable? It is 13 characters, using letters, digits, `-` and `/`.
   Should we include an outlet code?
4. Later, offline billing gives each counter device its own series (for example `FY27-28/C1/00001`). Are several
   series per outlet acceptable if each is reported in Table 13?
5. A number is reserved just before the bill is saved. If saving fails, that number is skipped. Is an occasional
   gap acceptable if it is reported as cancelled in Table 13, or must the series be strictly gapless?
6. When a dish is taken off an order after its bill was made, today the bill is **updated in place** with the same
   number and a new total. Should a credit note be issued instead, leaving the original bill unchanged?

## B. Composition scheme restaurants

**Background.**
- A restaurant can tick "composition scheme" in its tax settings, but the bill calculation ignored that tick.
- With "GST enabled" also ticked, such a restaurant's bills added GST, split as CGST and SGST.
- In the database we could check on 30 Nov 2026, **no** restaurant had the composition tick. Production may
  differ; the report script `backend/scripts/report_composition_gst.py` lists them.

**What we plan** (subject to your answers):
- composition restaurants never charge GST;
- their bill is titled "Bill of Supply" instead of "Tax Invoice";
- the bill carries the composition declaration.

7. Please confirm that a composition-scheme restaurant must not collect tax from customers. What exact wording
   must the bill carry, and where? Our understanding to check: the title "Bill of Supply" and words to the effect
   of "composition taxable person, not eligible to collect tax on supplies".
8. Is anything required on the diner-facing menu or ordering page as well as the bill, given that we show prices
   inside the menu?
9. If a composition restaurant has already charged GST on bills, what should it do with the amount collected,
   and should we tell those owners proactively?
10. Can a composition restaurant add a service charge? If so, how should it appear on a Bill of Supply?
11. Should the software refuse to charge GST when the restaurant has not entered a GSTIN? Today it allows it.

## C. Answers

| # | Answer | Date | By |
|---|---|---|---|
| | | | |
