# Production item. Push with: pnpm env:vercel production
# Do not load this file on a laptop.

PUBLIC_BASE_URL=https://show.imeatsack.com
VIEW_PUBLIC_BASE_URL=https://s.imeatsack.com
# lanyard sign-in origin (not secret), e.g. the account service's https origin. Empty keeps sign-in off.
LANYARD_URL=
KV_REST_API_URL=op://${OP_VAULT:-mep374l3cpdtzwibf5fswsimbi}/gzow46cckd6yenaplpsv3mre6y/KV_REST_API_URL
KV_REST_API_TOKEN=op://${OP_VAULT:-mep374l3cpdtzwibf5fswsimbi}/gzow46cckd6yenaplpsv3mre6y/KV_REST_API_TOKEN
R2_ACCOUNT_ID=op://${OP_VAULT:-mep374l3cpdtzwibf5fswsimbi}/gzow46cckd6yenaplpsv3mre6y/R2_ACCOUNT_ID
R2_ACCESS_KEY_ID=op://${OP_VAULT:-mep374l3cpdtzwibf5fswsimbi}/gzow46cckd6yenaplpsv3mre6y/R2_ACCESS_KEY_ID
R2_SECRET_ACCESS_KEY=op://${OP_VAULT:-mep374l3cpdtzwibf5fswsimbi}/gzow46cckd6yenaplpsv3mre6y/R2_SECRET_ACCESS_KEY
R2_BUCKET_NAME=op://${OP_VAULT:-mep374l3cpdtzwibf5fswsimbi}/gzow46cckd6yenaplpsv3mre6y/R2_BUCKET_NAME
BLOB_READ_WRITE_TOKEN=op://${OP_VAULT:-mep374l3cpdtzwibf5fswsimbi}/gzow46cckd6yenaplpsv3mre6y/BLOB_READ_WRITE_TOKEN
# Lets the operator attach custom domains (pnpm domain). Empty turns that off.
OPERATOR_TOKEN=op://${OP_VAULT:-mep374l3cpdtzwibf5fswsimbi}/gzow46cckd6yenaplpsv3mre6y/OPERATOR_TOKEN
