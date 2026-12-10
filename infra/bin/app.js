import { App } from "aws-cdk-lib";
import { NexoraStack } from "../lib/nexora-stack.js";

const app = new App();
new NexoraStack(app, "NexoraStack", {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION || "ap-south-1" },
  description: "NEXORA/AI - S3 + CloudFront site, HTTP API + Lambda, DynamoDB",
});
