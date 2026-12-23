# Call Walls beta validation

This is a descriptive preview. No decision, alert, paper order or live order consumes these labels. The existing Net Drift pane is unchanged. The flow archive aggregates minutes without strikes, so it cannot establish the predictive accuracy of this rule.

## Frozen inputs

- In the 15 minutes ending at the options tape timestamp, sum buyer-initiated call and seller-initiated put premiums in USD and subtract seller-initiated calls and buyer-initiated puts. Match the exact strike and active filtered expiries. Use the reconciled trade set, never the short list of recent prints. An unavailable or incomplete window is different from a verified window with no matching trades.
- Require three or more prints, combination legs below half of premium and absolute signed flow at least 20% of gross premium. Count prints, not independent traders. Without price confirmation, arrows indicate premium direction alone.
- Use 15 contiguous, closed one-minute BTCUSDT bars on the selected Binance venue. Sum taker-buy minus taker-sell volume for the volume delta. Chart timeframe and study settings are independent. Check for a touch from below within the last five bars, allowing a 0.1% band. Require the touch no later than the penultimate close.
- For Rejection, require both latest closes below the band, negative volume delta and a 15-minute gross call GEX increase of at least 2%. For Breakout, require both above the band, positive volume delta and a decrease of at least 2%. An observed leader younger than five minutes cannot qualify. With at least five prior confirmed tests at the strike over seven days, block Rejection at or below 30% held and Breakout at or above 70%. Missing history provides no vote. Exact expiry views have no bucket-level hold veto.
- Compare that base direction with signed flow. Agreement confirms the badge. Disagreement yields Mixed. All cutoffs are hypotheses.

## Forward evaluation

1. Freeze the first qualifying observation per strike for 65 minutes, including disagreements. Scope records by browser, venue, metric and expiry selection. The preview stores up to 1,000 records over 30 days per scope locally while the live Call Walls view is open. The sample depends on when the terminal is open.
2. Check the first minute close at least 60 minutes later. A hit must be beyond both the recorded price and strike in the proposed direction. Ties are misses. Count missing bars separately. Never substitute a later close. Scoring uses the last 180 candles, so long offline intervals can leave missing outcomes.
3. Review Rejection and Breakout separately. Compare hit counts and denominators for flow agreement and disagreement. Keep missing and pending counts visible. These observations are correlated and selection is nonrandom.
4. Before any upgrade, use a separate, later chronological sample with fixed thresholds. Purge overlapping windows across strikes, compare against the base rule on the same eligible events, report coverage, and estimate uncertainty by resampling whole UTC days. Require a positive lower 95% confidence bound on the improvement for each direction and check robustness across volatility regimes. If coverage is sparse, the interval includes zero or results reverse across regimes, retain the experimental label. This independent review is prospective and is not automated by the preview.
