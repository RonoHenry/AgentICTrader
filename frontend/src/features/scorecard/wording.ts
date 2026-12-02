/**
 * The project's wording rule (frontend-suite Requirement 2.6): a result at its null is "no better than" the null, with
 * both numbers (the CIBar says so). These words are kept for a result that passed its pre-registered test, under a
 * label naming that test (`data-passed-test`); the Scorecard's own words never use them.
 */
export const FORBIDDEN = /\b(edges?|works|confirmed|proven)\b/i
