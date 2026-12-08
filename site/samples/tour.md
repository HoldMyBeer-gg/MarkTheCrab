# Field notes: tide pool survey

*Low tide, 6:42 am. Forty minutes before the water comes back.*

- [x] Count the hermit crabs in pool 3
- [x] Photograph the anemones
- [ ] Measure salinity again at noon

The pool cools as the tide returns. Newton's law fits the first hour well:

$$
T(t) = T_{sea} + (T_0 - T_{sea})\,e^{-kt}
$$

```mermaid
flowchart LR
  A[Low tide] --> B{Pool exposed?}
  B -- yes --> C[Count and photograph]
  B -- no --> D[Wait for the ebb]
  C --> E[Log the numbers]
```

> Pool 3 had twenty-one hermit crabs today. ==A new record.==
