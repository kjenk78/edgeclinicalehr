# AI scribe setup

Off until all of these are set on the server, and then off for each clinic until the organization administrator turns it on.

1. Accept the Google Cloud BAA for the account that runs the EHR.
2. Enable the Google AI service (`aiplatform.googleapis.com`) and give the EHR's service account the `roles/aiplatform.user` role.
3. Set `EDGE_SCRIBE_MODE=live`, `EDGE_SCRIBE_BAA_CONFIRMED=true` and `EDGE_SCRIBE_MODEL` (a generally available Gemini model that accepts audio). `EDGE_SCRIBE_LOCATION` is optional and defaults to `us`, the endpoint that keeps processing inside the United States. Use `gemini-3.8-flash`; Google may retire it from September 2, 2027.
4. Review Google's data caching and abuse-monitoring settings for the project before using patient audio.
5. Test with a made-up conversation before the first real visit: `node scripts/scribe-check.mjs` sends the computer-voiced conversation in `tests/fixtures/scribe-sample.webm` and prints the draft. It costs about a cent.

Audio goes from the browser to the EHR server to Google. The EHR never saves or logs it. A draft is kept for its own provider until it is used or discarded, for at most 24 hours. `EDGE_SCRIBE_MODE=demo` returns a fixed made-up draft and works only with the in-memory test store.
