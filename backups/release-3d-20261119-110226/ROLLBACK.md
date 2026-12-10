# Rollback for release 20261119-110226

Backup: /home/rohan/nexora-backups/pre3d-20261118-130424 (read-only). Each block sets its own paths.

## A. Redeploy the Backup's cloud assembly (no vite build, no npm run deploy)
```bash
ROOT='/home/rohan/Downloads/newubnatu/newubnatu/ai project'; BK='/home/rohan/nexora-backups/pre3d-20261118-130424'
cd "$BK" && grep -v '  \./SHA256SUMS$' SHA256SUMS | sha256sum -c --quiet -
TMP="$(mktemp -d)" && cp -a "$BK/cdk.out" "$TMP/cdk.out" && chmod -R u+w "$TMP/cdk.out"
cd "$ROOT/infra" && npx cdk deploy --app "$TMP/cdk.out" NexoraStack
cd "$ROOT" && node scripts/release/live-check.mjs --expect-rollback
# The live index.html then references assets/index-DmxHjaOc.js and assets/index-BM-B-gH6.css.
```

## B. If path A fails
Stop, report the error output and wait. Only with the user's explicit approval, restore the live files directly
(possible because this release changes only the frontend):
```bash
BK='/home/rohan/nexora-backups/pre3d-20261118-130424'; BUCKET="$(cat "$BK/site-bucket.txt")"
DIST_ID="$(aws cloudformation describe-stack-resources --region ap-south-1 --stack-name NexoraStack \
  --query "StackResources[?ResourceType=='AWS::CloudFront::Distribution'].PhysicalResourceId" --output text)"
aws s3 sync "$BK/site/" "s3://$BUCKET/" --delete
aws cloudfront create-invalidation --distribution-id "$DIST_ID" --paths "/*"
```

## C. Source rollback (only when asked)
```bash
ROOT='/home/rohan/Downloads/newubnatu/newubnatu/ai project'; BK='/home/rohan/nexora-backups/pre3d-20261118-130424'
STAMP="$(date -u +%Y%m%d-%H%M%S)"; mkdir -p "$ROOT/rollback-aside/$STAMP"
for p in src api public index.html package.json package-lock.json vite.config.js .oxlintrc.json; do
  mv "$ROOT/$p" "$ROOT/rollback-aside/$STAMP/" && cp -a "$BK/source/$p" "$ROOT/$p" && chmod -R u+w "$ROOT/$p"
done
cd "$ROOT" && npm ci
```

## Deleting the Release_Record (only when the user decides to)
```bash
REC='/home/rohan/Downloads/newubnatu/newubnatu/ai project/backups/release-3d-20261119-110226'
chmod -R u+w "$REC" && rm -rf "$REC"
```
