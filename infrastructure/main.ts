import { App, Stack, StackProps, CfnOutput, Duration, RemovalPolicy, Tags } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as secrets from 'aws-cdk-lib/aws-secretsmanager';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import { Construct } from 'constructs';
export class ShowcaseStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);
    Tags.of(this).add('Project', 'PERPI-DRS');
    Tags.of(this).add('Environment', 'Showcase');
    const vpc = new ec2.Vpc(this, 'Network', {
      maxAzs: 2,
      natGateways: 0,
      subnetConfiguration: [
        { name: 'Application', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
        { name: 'Database', subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
      ],
    });
    const applicationGroup = new ec2.SecurityGroup(this, 'ApplicationAccess', {
      vpc,
      description: 'Only VPC traffic reaches the application port',
    });
    applicationGroup.addIngressRule(ec2.Peer.ipv4(vpc.vpcCidrBlock), ec2.Port.tcp(3001));
    const databaseGroup = new ec2.SecurityGroup(this, 'DatabaseAccess', { vpc });
    databaseGroup.addIngressRule(applicationGroup, ec2.Port.tcp(3306));
    const database = new rds.DatabaseInstance(this, 'RecordsDatabase', {
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [databaseGroup],
      engine: rds.DatabaseInstanceEngine.mariaDb({
        version: rds.MariaDbEngineVersion.of('10.11.19', '10.11'),
      }),
      instanceType: ec2.InstanceType.of(ec2.InstanceClass.T4G, ec2.InstanceSize.MICRO),
      credentials: rds.Credentials.fromGeneratedSecret('drs_admin'),
      multiAz: false,
      publiclyAccessible: false,
      storageEncrypted: true,
      allocatedStorage: 20,
      maxAllocatedStorage: 40,
      backupRetention: Duration.days(7),
      deleteAutomatedBackups: false,
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
      autoMinorVersionUpgrade: true,
    });
    const files = new s3.Bucket(this, 'PrivateFiles', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.KMS_MANAGED,
      versioned: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const repository = new ecr.Repository(this, 'ApplicationImages', {
      imageScanOnPush: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const appCredentials = new secrets.Secret(this, 'ApplicationCredentials', {
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ username: 'perpi_drs_app' }),
        generateStringKey: 'password',
        passwordLength: 48,
        excludePunctuation: true,
      },
    });
    const sessionSecret = new secrets.Secret(this, 'SessionSecret', {
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
    });
    const backupKey = new secrets.Secret(this, 'BackupKey', {
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ key: 'not-initialized' }),
        generateStringKey: 'nonce',
        passwordLength: 64,
        excludePunctuation: true,
      },
    });
    for (const secret of [appCredentials, sessionSecret, backupKey])
      secret.applyRemovalPolicy(RemovalPolicy.RETAIN);
    const logGroup = new logs.LogGroup(this, 'ApplicationLogs', {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const taskRole = new iam.Role(this, 'ApplicationRole', {
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
    });
    files.grantReadWrite(taskRole);
    appCredentials.grantRead(taskRole);
    sessionSecret.grantRead(taskRole);
    const executionRole = new iam.Role(this, 'ExecutionRole', {
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AmazonECSTaskExecutionRolePolicy'),
      ],
    });
    repository.grantPull(executionRole);
    appCredentials.grantRead(executionRole);
    sessionSecret.grantRead(executionRole);
    logGroup.grantWrite(executionRole);
    const infrastructureRole = new iam.Role(this, 'InfrastructureRole', {
      assumedBy: new iam.ServicePrincipal('ecs.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'AmazonECSInfrastructureRoleforExpressGatewayServices',
        ),
      ],
    });
    const cluster = new ecs.Cluster(this, 'ApplicationCluster', { vpc });
    const environment: Record<string, string> = {
      NODE_ENV: 'production',
      PORT: '3001',
      DB_HOST: database.dbInstanceEndpointAddress,
      DB_PORT: '3306',
      DB_NAME: 'perphmzc_perpidts2',
      DB_USER: 'perpi_drs_app',
      PLATFORM_DB: 'perpi_drs_platform',
      DB_TLS: 'true',
      DB_SSL_CA_FILE: '/app/certificates/rds.pem',
      STORAGE_DRIVER: 's3',
      S3_BUCKET: files.bucketName,
      AWS_REGION: this.region,
      APP_ORIGIN: this.node.tryGetContext('appOrigin') || 'https://configure-origin.invalid',
    };
    const maintenanceRole = new iam.Role(this, 'MaintenanceRole', {
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
    });
    files.grantReadWrite(maintenanceRole);
    const maintenanceExecution = new iam.Role(this, 'MaintenanceExecution', {
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AmazonECSTaskExecutionRolePolicy'),
      ],
    });
    repository.grantPull(maintenanceExecution);
    for (const secret of [appCredentials, backupKey, database.secret!])
      secret.grantRead(maintenanceExecution);
    const maintenance = new ecs.FargateTaskDefinition(this, 'MaintenanceTaskDefinition', {
      cpu: 256,
      memoryLimitMiB: 1024,
      taskRole: maintenanceRole,
      executionRole: maintenanceExecution,
    });
    maintenance.addContainer('maintenance', {
      image: ecs.ContainerImage.fromEcrRepository(
        repository,
        (this.node.tryGetContext('imageTag') || 'showcase') + '-maintenance',
      ),
      environment: {
        ...environment,
        DB_ADMIN_USER: 'drs_admin',
        MIGRATION_BUCKET: files.bucketName,
      },
      secrets: {
        DB_PASSWORD: ecs.Secret.fromSecretsManager(appCredentials, 'password'),
        DB_ADMIN_PASSWORD: ecs.Secret.fromSecretsManager(database.secret!, 'password'),
        BACKUP_KEY: ecs.Secret.fromSecretsManager(backupKey, 'key'),
      },
      command: ['node', '--import', 'tsx', 'tools/cloud-restore.ts'],
      logging: ecs.LogDrivers.awsLogs({ streamPrefix: 'maintenance', logGroup }),
    });
    if (this.node.tryGetContext('enableApp') === 'true') {
      const service = new ecs.CfnExpressGatewayService(this, 'Application', {
        cluster: cluster.clusterArn,
        serviceName: 'perpi-drs-showcase',
        cpu: '256',
        memory: '1024',
        executionRoleArn: executionRole.roleArn,
        infrastructureRoleArn: infrastructureRole.roleArn,
        taskRoleArn: taskRole.roleArn,
        healthCheckPath: '/api/v1/healthz',
        networkConfiguration: {
          subnets: vpc.publicSubnets.map((subnet) => subnet.subnetId),
          securityGroups: [applicationGroup.securityGroupId],
        },
        scalingTarget: { minTaskCount: 1, maxTaskCount: 1 },
        primaryContainer: {
          image: repository.repositoryUriForTag(this.node.tryGetContext('imageTag') || 'showcase'),
          containerPort: 3001,
          environment: Object.entries(environment).map(([name, value]) => ({ name, value })),
          secrets: [
            { name: 'DB_PASSWORD', valueFrom: appCredentials.secretArn + ':password::' },
            { name: 'SESSION_SECRET', valueFrom: sessionSecret.secretArn },
          ],
          awsLogsConfiguration: { logGroup: logGroup.logGroupName, logStreamPrefix: 'application' },
        },
      });
      new CfnOutput(this, 'ShowcaseUrl', { value: service.attrEndpoint });
      new CfnOutput(this, 'ServiceArn', { value: service.attrServiceArn });
    }
    new cloudwatch.Alarm(this, 'LowDatabaseStorage', {
      metric: database.metricFreeStorageSpace(),
      threshold: 2 * 1024 ** 3,
      evaluationPeriods: 2,
      comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
    });
    new cloudwatch.Alarm(this, 'DatabaseCpu', {
      metric: database.metricCPUUtilization(),
      threshold: 85,
      evaluationPeriods: 3,
    });
    const outputs = {
      RepositoryUri: repository.repositoryUri,
      DatabaseHost: database.dbInstanceEndpointAddress,
      DatabaseSecret: database.secret!.secretArn,
      AppSecret: appCredentials.secretArn,
      BackupKeySecret: backupKey.secretArn,
      FilesBucket: files.bucketName,
      Cluster: cluster.clusterName,
      MaintenanceTask: maintenance.taskDefinitionArn,
      ApplicationSecurityGroup: applicationGroup.securityGroupId,
      PublicSubnets: vpc.publicSubnets.map((subnet) => subnet.subnetId).join(','),
      LogGroup: logGroup.logGroupName,
    };
    for (const [name, value] of Object.entries(outputs)) new CfnOutput(this, name, { value });
  }
}
if (require.main === module) {
  const app = new App();
  new ShowcaseStack(app, 'PerpiDrsShowcase', {
    env: {
      account: process.env.CDK_DEFAULT_ACCOUNT,
      region: process.env.CDK_DEFAULT_REGION || 'ap-southeast-1',
    },
  });
}
