# Receipt artwork and fonts

These local assets reproduce the approved cream-and-gold Caparra receipt design.
They load only for the receipt exporter and do not change the app's global fonts.

- `caparra-gold.webp`: the approved generated Caparra sculpture, encoded as WebP from the original PNG.
- `receipt-display-bold.woff2`: Manrope Bold; see `Manrope-OFL.txt`.
- `receipt-body-regular.woff2` and `receipt-body-bold.woff2`: DM Sans; see `DMSans-OFL.txt`.
- `receipt-naira-regular.woff2` and `receipt-naira-bold.woff2`: Noto Sans subsets containing only U+20A6 (the naira sign); see `NotoSans-OFL.txt`.

The fonts are the same static faces embedded in the approved design preview, converted to WOFF2.
Receipt amounts, rates, dates and states are drawn as text from the quote data.
The artwork contains no transaction data.
