# #554 Call Naver news search through NAVER API HUB

- The Naver Developers search API moved to NAVER API HUB. `naverNewsSource` now calls `https://naverapihub.apigw.ntruss.com/search/v1/news` with `format=json` and sends the keys as `X-NCP-APIGW-API-KEY-ID` and `X-NCP-APIGW-API-KEY`. Query parameters and the response shape are unchanged, so `parseNaverNews` did not change.
- `.env.example` points the two keys at the shared SSM parameters `/sirloinbh/shared/naver-client-id` and `/sirloinbh/shared/naver-client-secret` (the new keys live there).
- Test: the Naver source test checks the new URL, `format=json`, and the new headers.
- Not checked: one real call with the SSM keys (no AWS credentials in the agent session). User step after deploy: run a news fetch and confirm items arrive.
