# Pass every documented setting to the api container (#566)

Issue: https://github.com/sirloinbh/money-ledger/issues/566

## What changed

- `compose.yaml`: the `api` service now gets `PRICE_JOBS`, `JOBS_MODE`, `KIS_APP_KEY`, `KIS_APP_SECRET`, `ECOS_API_KEY`, `DATA_GO_KR_SERVICE_KEY`, `PHOTO_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and the five `KAKAO_*` settings of "send to me". Compose passes only the keys it names, so before this a value in the server `.env` or SSM never reached the server.
- `.env.example`: the second `KIS_APP_KEY` / `KIS_APP_SECRET` block is gone, and the added keys are marked `@used=backend,compose`.
- `PRICE_SOURCE` is deliberately not passed: it only turns on fake prices, which the production image refuses.

## Tests

- `backend/test/compose-env.test.ts`: every key in `.env.example` is in the api environment or on a short list with the reason it is not; no key appears twice.

## Effect on the server

An empty value behaves as before (the feature says it is not set up). A feature whose keys are already in the server `.env` or SSM turns on with the next deploy.

## Verification

- Local: format, lint, typecheck and `compose-env.test.ts`. The containers were not started locally (Docker is off on this PC).
