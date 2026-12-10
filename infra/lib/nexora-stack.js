import path from "node:path";
import { fileURLToPath } from "node:url";
import { Stack, Duration, RemovalPolicy, CfnOutput, Fn } from "aws-cdk-lib";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as apigw from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as iam from "aws-cdk-lib/aws-iam";
import * as budgets from "aws-cdk-lib/aws-budgets";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cwActions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subs from "aws-cdk-lib/aws-sns-subscriptions";

const ADMIN_EMAIL = "mugalerohan45@gmail.com"; // admin access + budget/alarm notifications
const CONTACT_EMAIL = "mugalerohan2003@gmail.com"; // receives contact-form and lead emails
const MONTHLY_BUDGET_USD = 20;
const BEDROCK_MODELS = ["deepseek.v3.2", "openai.gpt-oss-120b-1:0", "qwen.qwen3-32b-v1:0"];

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const SECRET_NAME = "nexora/app"; // created outside CDK so values never appear in templates

export class NexoraStack extends Stack {
  constructor(scope, id, props) {
    super(scope, id, props);

    /* ── Data ─────────────────────────────────────────── */
    const users = new dynamodb.Table(this, "UsersTable", {
      partitionKey: { name: "id", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: RemovalPolicy.RETAIN, // never lose user accounts on stack delete
    });
    users.addGlobalSecondaryIndex({
      indexName: "phone-index",
      partitionKey: { name: "phone", type: dynamodb.AttributeType.STRING },
    });

    const otp = new dynamodb.Table(this, "OtpTable", {
      partitionKey: { name: "k", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      removalPolicy: RemovalPolicy.DESTROY, // short-lived codes and counters only
    });

    // Per-user workspace data: projects, tasks, agents, runs, rules, integrations, activity, notifications.
    const app = new dynamodb.Table(this, "AppTable", {
      partitionKey: { name: "u", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl", // activity, notifications and chat history expire
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: RemovalPolicy.RETAIN, // never lose workspace data on stack delete
    });

    const secret = secretsmanager.Secret.fromSecretNameV2(this, "AppSecret", SECRET_NAME);

    /* ── Shared Lambda settings ───────────────────────── */
    const sharedEnv = {
      NODE_ENV: "production",
      USERS_TABLE: users.tableName,
      OTP_TABLE: otp.tableName,
      APP_TABLE: app.tableName,
      APP_SECRET_ID: SECRET_NAME,
      BEDROCK_REGION: this.region,
      ADMIN_EMAILS: ADMIN_EMAIL,
      // Public site address for links in emails (invites, integrations). A literal, because the
      // distribution depends on the API, so referencing its domain here would be circular.
      APP_URL: "https://d2vi9rrz7c2cd8.cloudfront.net",
      CONTACT_EMAIL,
      AI_USER_DAILY_LIMIT_USD: "1",
      AI_GLOBAL_MONTHLY_LIMIT_USD: "20",
    };
    const fnDefaults = {
      handler: "handler",
      projectRoot: ROOT,
      depsLockFilePath: path.join(ROOT, "package-lock.json"),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512, // bcrypt is CPU-bound; more memory = more CPU
      bundling: { format: OutputFormat.CJS, minify: true, sourceMap: false, target: "node22" },
    };

    // Bedrock: only the four models NEXORA uses. Nova Lite runs through the APAC cross-region profile,
    // which needs the profile ARN plus the model ARN in each APAC destination region.
    const bedrockPolicy = new iam.PolicyStatement({
      actions: ["bedrock:InvokeModel"],
      resources: [
        ...BEDROCK_MODELS.map((id) => `arn:aws:bedrock:${this.region}::foundation-model/${id}`),
        `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/apac.amazon.nova-lite-v1:0`,
        "arn:aws:bedrock:*::foundation-model/amazon.nova-lite-v1:0",
      ],
    });

    /* ── Worker: runs AI agent jobs asynchronously ────── */
    const workerFn = new NodejsFunction(this, "WorkerFunction", {
      ...fnDefaults,
      entry: path.join(ROOT, "api/worker.js"),
      timeout: Duration.minutes(2),
      environment: sharedEnv,
      retryAttempts: 0, // a failed run is recorded as failed; never re-run (and re-bill) automatically
      logGroup: new logs.LogGroup(this, "WorkerLogs", { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.DESTROY }),
    });

    /* ── API: Lambda + HTTP API ───────────────────────── */
    const apiFn = new NodejsFunction(this, "ApiFunction", {
      ...fnDefaults,
      entry: path.join(ROOT, "api/handler.js"),
      timeout: Duration.seconds(29), // HTTP API integrations time out at 30 s (Copilot replies)
      environment: { ...sharedEnv, WORKER_FUNCTION_NAME: workerFn.functionName },
      logGroup: new logs.LogGroup(this, "ApiLogs", {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
    });

    for (const fn of [apiFn, workerFn]) {
      users.grantReadWriteData(fn);
      otp.grantReadWriteData(fn);
      app.grantReadWriteData(fn);
      secret.grantRead(fn);
      fn.addToRolePolicy(bedrockPolicy);
    }
    workerFn.grantInvoke(apiFn);
    // System health page (admins): CloudWatch GetMetricData has no resource-level permissions.
    apiFn.addToRolePolicy(new iam.PolicyStatement({ actions: ["cloudwatch:GetMetricData"], resources: ["*"] }));

    const httpApi = new apigw.HttpApi(this, "HttpApi", {
      defaultIntegration: new HttpLambdaIntegration("ApiIntegration", apiFn),
    });
    apiFn.addEnvironment("HTTP_API_ID", httpApi.apiId);
    // Stage-wide throttling as a backstop to the per-IP limits in the app.
    httpApi.defaultStage.node.defaultChild.addPropertyOverride("DefaultRouteSettings", {
      ThrottlingBurstLimit: 50,
      ThrottlingRateLimit: 25,
    });
    const apiDomain = Fn.select(2, Fn.split("/", httpApi.apiEndpoint)); // https://<id>.execute-api... -> host

    /* ── Site: private S3 bucket behind CloudFront ────── */
    const siteBucket = new s3.Bucket(this, "SiteBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // SPA routing: any path without a file extension serves index.html.
    const spaRewrite = new cloudfront.Function(this, "SpaRewrite", {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(
        "function handler(event){var r=event.request;if(r.uri.indexOf('.')===-1){r.uri='/index.html';}return r;}",
      ),
    });

    const apiRequestPolicy = new cloudfront.OriginRequestPolicy(this, "ApiRequestPolicy", {
      headerBehavior: cloudfront.OriginRequestHeaderBehavior.allowList("CloudFront-Viewer-Address", "Origin", "Content-Type"),
      cookieBehavior: cloudfront.OriginRequestCookieBehavior.all(),
      queryStringBehavior: cloudfront.OriginRequestQueryStringBehavior.all(),
    });

    const distribution = new cloudfront.Distribution(this, "SiteDistribution", {
      comment: "NEXORA/AI",
      defaultRootObject: "index.html",
      priceClass: cloudfront.PriceClass.PRICE_CLASS_200, // includes India edge locations
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        functionAssociations: [{ function: spaRewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
        compress: true,
      },
      additionalBehaviors: {
        "/api/*": {
          origin: new origins.HttpOrigin(apiDomain, { protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: apiRequestPolicy,
          responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        },
      },
    });

    new s3deploy.BucketDeployment(this, "DeploySite", {
      sources: [s3deploy.Source.asset(path.join(ROOT, "dist"))],
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ["/*"],
      memoryLimit: 512,
    });

    /* ── Cost guard + alerts ──────────────────────────── */
    new budgets.CfnBudget(this, "MonthlyBudget", {
      budget: {
        budgetName: "nexora-monthly",
        budgetType: "COST",
        timeUnit: "MONTHLY",
        budgetLimit: { amount: MONTHLY_BUDGET_USD, unit: "USD" },
      },
      notificationsWithSubscribers: [
        { notification: { notificationType: "ACTUAL", comparisonOperator: "GREATER_THAN", threshold: 80, thresholdType: "PERCENTAGE" }, subscribers: [{ subscriptionType: "EMAIL", address: ADMIN_EMAIL }] },
        { notification: { notificationType: "FORECASTED", comparisonOperator: "GREATER_THAN", threshold: 100, thresholdType: "PERCENTAGE" }, subscribers: [{ subscriptionType: "EMAIL", address: ADMIN_EMAIL }] },
      ],
    });

    const alerts = new sns.Topic(this, "AlertsTopic", { displayName: "NEXORA alerts" });
    alerts.addSubscription(new subs.EmailSubscription(ADMIN_EMAIL)); // AWS emails a confirmation link first
    const alarmOn = (id, metric, description) => {
      const alarm = new cloudwatch.Alarm(this, id, {
        metric, threshold: 5, evaluationPeriods: 1, alarmDescription: description,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      });
      alarm.addAlarmAction(new cwActions.SnsAction(alerts));
    };
    alarmOn("ApiErrorsAlarm", apiFn.metricErrors({ period: Duration.minutes(5), statistic: "Sum" }), "NEXORA API Lambda: 5+ errors in 5 minutes");
    alarmOn("WorkerErrorsAlarm", workerFn.metricErrors({ period: Duration.minutes(5), statistic: "Sum" }), "NEXORA agent worker: 5+ errors in 5 minutes");
    alarmOn("Api5xxAlarm", httpApi.metricServerError({ period: Duration.minutes(5), statistic: "Sum" }), "NEXORA HTTP API: 5+ server errors in 5 minutes");

    new CfnOutput(this, "SiteUrl", { value: `https://${distribution.distributionDomainName}` });
    new CfnOutput(this, "UsersTableName", { value: users.tableName });
    new CfnOutput(this, "AppTableName", { value: app.tableName });
    new CfnOutput(this, "ApiFunctionName", { value: apiFn.functionName });
    new CfnOutput(this, "WorkerFunctionName", { value: workerFn.functionName });
  }
}
