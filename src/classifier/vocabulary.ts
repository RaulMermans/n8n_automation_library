/**
 * Integration vocabulary.
 *
 * Integrations are DERIVED from node type strings by a generic rule (see `analyzeNodeType`), so any
 * new or community node yields an integration automatically. The tables below only:
 *   - mark n8n core/utility nodes as "not an integration",
 *   - give nicer display names for keys whose humanized form is wrong (e.g. openai → OpenAI),
 *   - collapse aliases (e.g. mistralcloud → mistral),
 *   - assign service groups used by architecture/category rules.
 * Unknown keys still become integrations (humanized name, no groups).
 */

export const BASE_PKG = 'n8n-nodes-base';
export const LC_PKG = '@n8n/n8n-nodes-langchain';

/** n8n-nodes-base types that are flow/utility logic, not external services. */
export const CORE_NODES = new Set([
  'stickyNote', 'set', 'if', 'switch', 'merge', 'code', 'function', 'functionItem', 'noOp', 'splitOut', 'splitInBatches',
  'filter', 'aggregate', 'wait', 'stopAndError', 'respondToWebhook', 'executeWorkflow', 'executeWorkflowTrigger',
  'html', 'htmlExtract', 'markdown', 'itemLists', 'limit', 'removeDuplicates', 'sort', 'summarize', 'dateTime', 'crypto',
  'xml', 'convertToFile', 'extractFromFile', 'spreadsheetFile', 'moveBinaryData', 'readBinaryFile', 'readBinaryFiles',
  'writeBinaryFile', 'readWriteFile', 'compression', 'renameKeys', 'compareDatasets', 'editImage', 'executionData',
  'form', 'manualTrigger', 'start', 'scheduleTrigger', 'cron', 'interval', 'webhook', 'formTrigger', 'errorTrigger',
  'debugHelper', 'dataTable', 'executeCommand', 'localFileTrigger', 'n8nTrainingCustomerDatastore', 'n8nTrainingCustomerMessenger',
  'workflowTrigger', 'readPDF', 'jwt', 'totp', 'aiTransform', 'simulate', 'simulateTrigger', 'splitInBatchesV3', 'evaluation',
  'evaluationTrigger', 'rssFeedRead', 'rssFeedReadTrigger', 'emailReadImap', 'emailSend', 'httpRequest', 'graphql', 'ssh', 'ftp',
  'n8n', 'n8nTrigger', 'git', 'mqtt', 'mqttTrigger', 'amqp', 'amqpTrigger', 'kafka', 'kafkaTrigger', 'rabbitmq', 'rabbitmqTrigger',
  'redis', 'redisTrigger', 'postgres', 'postgresTrigger', 'mySql', 'mySqlTrigger', 'microsoftSql', 'mongoDb', 'sseTrigger', 'iCal',
]);
/** Core nodes above that nonetheless represent an external system → their integration key. */
export const CORE_INTEGRATION: Record<string, string> = {
  rssFeedRead: 'rss', rssFeedReadTrigger: 'rss', emailReadImap: 'imap', emailSend: 'smtp', httpRequest: 'httprequest',
  graphql: 'graphql', ssh: 'ssh', ftp: 'ftp', n8n: 'n8napi', n8nTrigger: 'n8napi', git: 'git', mqtt: 'mqtt', mqttTrigger: 'mqtt',
  amqp: 'amqp', amqpTrigger: 'amqp', kafka: 'kafka', kafkaTrigger: 'kafka', rabbitmq: 'rabbitmq', rabbitmqTrigger: 'rabbitmq',
  redis: 'redis', redisTrigger: 'redis', postgres: 'postgres', postgresTrigger: 'postgres', mySql: 'mysql', mySqlTrigger: 'mysql',
  microsoftSql: 'microsoftsql', mongoDb: 'mongodb', iCal: 'ical',
};

/** LangChain-package nodes that are pure AI plumbing (no external provider). */
export const LC_LOGIC = new Set([
  'agent', 'agentTool', 'chainLlm', 'chainSummarization', 'chainRetrievalQa', 'outputParserStructured', 'outputParserAutofixing',
  'outputParserItemList', 'textSplitterRecursiveCharacterTextSplitter', 'textSplitterTokenSplitter', 'textSplitterCharacterTextSplitter',
  'documentDefaultDataLoader', 'documentJsonInputLoader', 'documentBinaryInputLoader', 'informationExtractor', 'textClassifier',
  'sentimentAnalysis', 'code', 'chatTrigger', 'manualChatTrigger', 'mcpTrigger', 'mcpClient', 'mcpClientTool', 'chat', 'guardrails',
  'modelSelector', 'chatHitlTool', 'retrieverVectorStore', 'retrieverWorkflow', 'retrieverContextualCompression', 'retrieverMultiQuery',
  'toolWorkflow', 'toolCode', 'toolCalculator', 'toolThink', 'toolVectorStore', 'memoryManager', 'memoryBufferWindow',
  'memoryChatRetriever', 'vectorStoreInMemory', 'vectorStoreInMemoryInsert', 'vectorStoreInMemoryLoad', 'toolExecutor',
]);
export const LC_SPECIAL: Record<string, string> = {
  toolHttpRequest: 'httprequest', openAiAssistant: 'openai', lmOpenHuggingFaceInference: 'huggingface',
  embeddingsHuggingFaceInference: 'huggingface', toolWikipedia: 'wikipedia', toolSerpApi: 'serpapi', toolWolframAlpha: 'wolframalpha',
  toolSearXng: 'searxng', rerankerCohere: 'cohere',
};

/** Alias collapsing (after lowercasing). */
export const KEY_ALIASES: Record<string, string> = {
  mistralcloud: 'mistral', mistralai: 'mistral', dataforseoserpapi: 'dataforseo', rssfeed: 'rss', rssfeedread: 'rss', emailsend: 'smtp', pdftoolkit: 'customjspdf', hdwlinkedinmanagement: 'hdwlinkedin', mongodbatlas: 'mongodb', sendinblue: 'brevo', s3: 'awss3',
  huggingfaceinference: 'huggingface', openhuggingfaceinference: 'huggingface', googlegeminisearch: 'googlegemini',
  geminisearchtool: 'googlegemini', x: 'twitter', gmailtool: 'gmail', klicktipp: 'klicktipp', vtigernode: 'vtiger',
  exploriumapinode: 'explorium', 'pdfco api': 'pdfco', elevenlabsnode: 'elevenlabs', oneshotsynch: 'oneshot',
  html2pdf: 'customjspdf', mergepdfs: 'customjspdf', pdftopng: 'customjspdf', compresspdf: 'customjspdf', websitescreenshot: 'customjspdf',
  dataforseolabsapi: 'dataforseo', dataforseobacklinksapi: 'dataforseo', nostrobotsread: 'nostr', tesseractnode: 'tesseract',
  lmchatxaigrok: 'xaigrok', googlepalm: 'googlegemini', googleai: 'googlegemini',
};

export const DISPLAY: Record<string, string> = {
  httprequest: 'HTTP/API', graphql: 'GraphQL', smtp: 'Email (SMTP)', imap: 'Email (IMAP)', rss: 'RSS', ssh: 'SSH', ftp: 'FTP',
  n8napi: 'n8n API', mqtt: 'MQTT', amqp: 'AMQP', ical: 'iCal', openai: 'OpenAI', azureopenai: 'Azure OpenAI', anthropic: 'Anthropic',
  googlegemini: 'Google Gemini', googlevertex: 'Google Vertex AI', ollama: 'Ollama', mistral: 'Mistral AI', groq: 'Groq',
  openrouter: 'OpenRouter', deepseek: 'DeepSeek', xaigrok: 'xAI Grok', awsbedrock: 'AWS Bedrock', huggingface: 'Hugging Face',
  cohere: 'Cohere', perplexity: 'Perplexity', aimlapi: 'AI/ML API', vercelaigateway: 'Vercel AI Gateway', qdrant: 'Qdrant',
  pinecone: 'Pinecone', pgvector: 'PGVector', milvus: 'Milvus', weaviate: 'Weaviate', zep: 'Zep', supabase: 'Supabase',
  postgres: 'Postgres', mysql: 'MySQL', mariadb: 'MariaDB', mongodb: 'MongoDB', redis: 'Redis', microsoftsql: 'Microsoft SQL',
  dynamodb: 'DynamoDB', clickhouse: 'ClickHouse', googlebigquery: 'Google BigQuery', nocodb: 'NocoDB', baserow: 'Baserow',
  googlesheets: 'Google Sheets', googledrive: 'Google Drive', googledocs: 'Google Docs', googleslides: 'Google Slides',
  googlecalendar: 'Google Calendar', googletasks: 'Google Tasks', googleforms: 'Google Forms', googletranslate: 'Google Translate',
  googleanalytics: 'Google Analytics', googlecloudnaturallanguage: 'Google Cloud Natural Language', gmail: 'Gmail',
  youtube: 'YouTube', hubspot: 'HubSpot', linkedin: 'LinkedIn', github: 'GitHub', gitlab: 'GitLab', clickup: 'ClickUp',
  mondaycom: 'monday.com', whatsapp: 'WhatsApp', microsoftteams: 'Microsoft Teams', microsoftoutlook: 'Microsoft Outlook',
  microsoftexcel: 'Microsoft Excel', microsoftonedrive: 'Microsoft OneDrive', awss3: 'AWS S3', awsses: 'AWS SES',
  awsrekognition: 'AWS Rekognition', awstextract: 'AWS Textract', awstranscribe: 'AWS Transcribe', awscomprehend: 'AWS Comprehend',
  awslambda: 'AWS Lambda', woocommerce: 'WooCommerce', wordpress: 'WordPress', openweathermap: 'OpenWeatherMap',
  hackernews: 'Hacker News', serpapi: 'SerpApi', wolframalpha: 'Wolfram Alpha', searxng: 'SearXNG', typeform: 'Typeform',
  jotform: 'JotForm', surveymonkey: 'SurveyMonkey', zohocrm: 'Zoho CRM', highlevel: 'HighLevel', servicenow: 'ServiceNow',
  pagerduty: 'PagerDuty', thehiveproject: 'TheHive', elevenlabs: 'ElevenLabs', brightdata: 'Bright Data', scrapegraphai: 'ScrapeGraphAI',
  firecrawl: 'Firecrawl', browseract: 'BrowserAct', facebookgraphapi: 'Facebook Graph API', dataforseo: 'DataForSEO',
  customjspdf: 'CustomJS PDF Toolkit', erpnext: 'ERPNext', nextcloud: 'Nextcloud', sendgrid: 'SendGrid', deepl: 'DeepL',
  quickchart: 'QuickChart', apitemplateio: 'APITemplate.io', youtubetranscripter: 'YouTube Transcript', seranking: 'SE Ranking',
  zerobounce: 'ZeroBounce', verifiemail: 'VerifiEmail', gotohuman: 'gotoHuman', tavily: 'Tavily', bravesearch: 'Brave Search',
  evolutionapi: 'Evolution API', uploadpost: 'Upload-Post', htmlcsstopdf: 'HTML/CSS to PDF', htmlcsstoimage: 'HTML/CSS to Image',
  documentgenerator: 'Document Generator', mindee: 'Mindee', twilio: 'Twilio', twitter: 'X (Twitter)',
  vlmrun: 'VLM Run', pdfco: 'PDF.co', kobotoolbox: 'KoboToolbox', feishu: 'Feishu',
  brevo: 'Brevo (Sendinblue)', quickbooks: 'QuickBooks', paypal: 'PayPal', activecampaign: 'ActiveCampaign', convertkit: 'ConvertKit',
  mailerlite: 'MailerLite', getresponse: 'GetResponse', bamboohr: 'BambooHR', posthog: 'PostHog', urlscanio: 'urlscan.io',
  sentryio: 'Sentry', circleci: 'CircleCI', travisci: 'Travis CI', customerio: 'Customer.io', coingecko: 'CoinGecko', jinaai: 'Jina AI',
  humanticai: 'Humantic AI', thehive: 'TheHive', awssns: 'AWS SNS', awssqs: 'AWS SQS', awsiam: 'AWS IAM',
  awscertificatemanager: 'AWS Certificate Manager', agilecrm: 'Agile CRM', explorium: 'Explorium', rocketchat: 'Rocket.Chat',
  microsoftsharepoint: 'Microsoft SharePoint', gsuiteadmin: 'Google Workspace Admin', cratedb: 'CrateDB', questdb: 'QuestDB',
  timescaledb: 'TimescaleDB', helpscout: 'Help Scout', invoiceninja: 'Invoice Ninja', microsofttodo: 'Microsoft To Do',
  lingvanex: 'Lingvanex', uptimerobot: 'UptimeRobot', googleads: 'Google Ads', facebookleadads: 'Facebook Lead Ads',
  gotowebinar: 'GoToWebinar', profitwell: 'ProfitWell', sms77: 'sms77', msg91: 'MSG91', ntfy: 'ntfy', googlesearchconsole: 'Google Search Console',
  googlefirebasecloudfirestore: 'Google Firebase Firestore', googlefirebaserealtimedatabase: 'Google Firebase Realtime Database',
  googlecloudstorage: 'Google Cloud Storage', googlecontacts: 'Google Contacts', googlebusinessprofile: 'Google Business Profile',
  venafitlsprotectcloud: 'Venafi TLS Protect Cloud', oracledatabase: 'Oracle Database', sqlite: 'SQLite', powerbi: 'Power BI',
  duckduckgo: 'DuckDuckGo', crawlee: 'Crawlee', tesseract: 'Tesseract', vtiger: 'Vtiger CRM', oneshot: '1Shot API',
};

const G = (group: string, keys: string) => keys.trim().split(/\s+/).map((k) => [k, group] as const);
const GROUP_PAIRS = [
  ...G('llm', 'openai azureopenai anthropic googlegemini googlevertex ollama mistral groq openrouter deepseek xaigrok awsbedrock huggingface cohere perplexity aimlapi vercelaigateway'),
  ...G('vector_db', 'qdrant pinecone pgvector milvus weaviate zep chroma pineconeassistant'),
  ...G('database', 'postgres mysql mariadb mongodb redis supabase microsoftsql snowflake clickhouse dynamodb elasticsearch googlebigquery questdb timescaledb cratedb oracledb sqlite googlefirebasecloudfirestore googlefirebaserealtimedatabase keyvaluestorage'),
  ...G('spreadsheet', 'googlesheets airtable microsoftexcel baserow nocodb smartsheet grist seatable'),
  ...G('messaging', 'slack telegram discord mattermost microsoftteams whatsapp twilio rocketchat matrix line googlechat zulip evolutionapi rapiwa wati pushover signl4 gotify pushbullet vonage messagebird plivo webex'),
  ...G('email', 'gmail microsoftoutlook smtp imap sendgrid mailgun awsses mailjet postmark brevo'),
  ...G('email_marketing', 'mailchimp activecampaign klicktipp mautic convertkit getresponse brevo lemlist emelia mailerlite sendgrid'),
  ...G('crm', 'hubspot salesforce pipedrive zohocrm copper keap highlevel agilecrm freshworkscrm affinity vtiger attio'),
  ...G('sales_enrichment', 'hunter clearbit dropcontact apollo lusha uproc prospectpro explorium lemlist emelia humanticai zerobounce verifiemail'),
  ...G('marketing', 'googleads facebookleadads googleanalytics seranking dataforseo bannerbear googlesearchconsole'),
  ...G('social', 'twitter linkedin facebookgraphapi facebook instagram reddit youtube tiktok bluesky pinterest threads blotato postiz uploadpost mastodon nostr connectsafelylinkedin'),
  ...G('cms', 'wordpress ghost medium webflow strapi contentful storyblok'),
  ...G('media_ai', 'elevenlabs stabilityai replicate leonardo heygen runway deepgram assemblyai awsrekognition awstranscribe googlecloudvision vlmrun tesseract fal midjourney youtubetranscripter'),
  ...G('ecommerce', 'shopify woocommerce magento2 gumroad paddle lemonsqueezy bigcommerce ebay etsy'),
  ...G('finance', 'stripe paypal quickbooks xero wise invoiceninja chargebee coinbase binance plaid freshbooks zohobooks mollie'),
  ...G('support', 'zendesk freshdesk intercom helpscout crisp gorgias servicenow zammad'),
  ...G('productivity', 'notion trello asana clickup jira linear mondaycom todoist googletasks googlecalendar microsofttodo basecamp coda wrike taiga dart googlekeep easyredmine clockify toggl harvest raindrop wekan beeminder'),
  // v1.1.0: message-queue / IoT infrastructure (evidence: reports/other-analysis.json)
  ...G('infra_messaging', 'mqtt amqp kafka rabbitmq awssns awssqs'),
  ...G('scheduling', 'googlecalendar calendly cal acuityscheduling zoom googlemeet'),
  ...G('code_hosting', 'github gitlab bitbucket git jira linear'),
  ...G('devops', 'github gitlab bitbucket git jenkins circleci travisci netlify vercel docker kubernetes awslambda cloudflare ssh ftp n8napi'),
  ...G('monitoring', 'pagerduty opsgenie signl4 uptimerobot sentryio grafana splunk thehiveproject venafitlsprotectcloud misp cortex urlscanio virustotal securityscorecard'),
  ...G('files', 'googledrive dropbox box microsoftonedrive awss3 nextcloud ftp uploadtourl'),
  ...G('documents', 'googledocs googleslides customjspdf pdfco documentgenerator pdfgeneratorapi htmlcsstopdf mindee awstextract apitemplateio'),
  ...G('scraping', 'apify firecrawl brightdata scrapegraphai decodo browseract airtop scrapeless puppeteer mrscraper browserflow scrapeops scrapingbee scrapernode jinaai phantombuster browserless zenrows'),
  ...G('search', 'serpapi tavily bravesearch perplexity wikipedia wolframalpha searxng hackernews rss exa newsapi'),
  ...G('analytics', 'googleanalytics googlebigquery metabase mixpanel segment posthog quickchart snowflake clickhouse'),
  ...G('forms', 'typeform jotform googleforms surveymonkey tally formstack wufoo kobotoolbox'),
  ...G('hr', 'bamboohr workable greenhouse lever personio'),
];
export const GROUPS: Record<string, string[]> = {};
for (const [k, g] of GROUP_PAIRS) (GROUPS[k] ??= []).push(g);

export interface NodeTypeInfo {
  type: string;
  pkg: string;
  base: string;
  displayBase: string; // base without Trigger/Tool (and community Node/Api) suffixes
  isLangchain: boolean;
  isCommunity: boolean;
  isTrigger: boolean;
  isTool: boolean;
  isSticky: boolean;
  integration: string | null; // normalized integration key
}

const TRIGGER_EXTRA = new Set(['webhook', 'cron', 'interval', 'start', 'emailReadImap']);
const LC_PREFIXES = ['lmChat', 'lm', 'embeddings', 'vectorStore', 'memory', 'reranker', 'tool', 'retriever', 'document'];

const lower = (s: string) => s.replace(/[^A-Za-z0-9 ]/g, '').toLowerCase();
const normKey = (s: string) => {
  const k = lower(s).replace(/\s+/g, ' ').trim();
  return KEY_ALIASES[k] ?? KEY_ALIASES[k.replace(/ /g, '')] ?? k.replace(/ /g, '');
};

const cache = new Map<string, NodeTypeInfo>();

export function analyzeNodeType(type: string): NodeTypeInfo {
  const hit = cache.get(type);
  if (hit) return hit;
  const dot = type.lastIndexOf('.');
  const pkg = dot === -1 ? '' : type.slice(0, dot);
  const base = dot === -1 ? type : type.slice(dot + 1);
  const isLangchain = pkg === LC_PKG;
  const isCommunity = pkg !== BASE_PKG && !isLangchain;
  const isSticky = pkg === BASE_PKG && base === 'stickyNote';
  const isTrigger = /Trigger$/.test(base) || (pkg === BASE_PKG && TRIGGER_EXTRA.has(base));
  const isTool = (/Tool$/.test(base) && base.length > 4) || (isLangchain && /^tool[A-Z]/.test(base)) || base === 'agentTool';

  let integration: string | null = null;
  let displayBase = base.replace(/Trigger$/, '').replace(/Tool$/, '');
  if (pkg === BASE_PKG) {
    // check both the raw base and its *Tool/*Trigger-stripped form against the core list
    const core = CORE_NODES.has(base) ? base : CORE_NODES.has(displayBase) ? displayBase : null;
    if (core) integration = CORE_INTEGRATION[core] ?? null;
    else integration = normKey(displayBase);
  } else if (isLangchain) {
    if (LC_SPECIAL[base]) integration = LC_SPECIAL[base];
    else if (!LC_LOGIC.has(base)) {
      let rest = base.replace(/Tool$/, '');
      for (const p of LC_PREFIXES) {
        if (rest.startsWith(p) && /^[A-Z]/.test(rest.slice(p.length))) { rest = rest.slice(p.length); break; }
      }
      rest = rest.replace(/Chat$/, '').replace(/^(Loader|Insert|Load)$/, '');
      if (rest === 'PGVector') integration = 'pgvector';
      else if (rest) integration = normKey(rest);
    }
  } else if (/^mcpClient/i.test(base)) {
    integration = null; // MCP client plumbing — captured by the `mcp` architecture flag instead
  } else {
    // community / custom package: service name from the node base (package name as fallback)
    displayBase = displayBase.replace(/(ApiNode|Node|Api)$/, '') || displayBase;
    integration = normKey(displayBase || pkg.split('/').pop()!.replace(/^n8n-nodes-/, ''));
  }
  if (integration === '') integration = null;
  const info = { type, pkg, base, displayBase, isLangchain, isCommunity, isTrigger, isTool, isSticky, integration };
  cache.set(type, info);
  return info;
}

export function displayName(key: string): string {
  if (DISPLAY[key]) return DISPLAY[key];
  return key.charAt(0).toUpperCase() + key.slice(1);
}

/** Better display name when the original camelCase base is available. */
export function displayNameFromBase(key: string, base: string): string {
  if (DISPLAY[key]) return DISPLAY[key];
  const clean = base.replace(/^(lmChat|lm|embeddings|vectorStore|memory|reranker|tool)(?=[A-Z])/, '').replace(/Chat$/, '');
  if (!/[a-z][A-Z]/.test(clean) && clean.toLowerCase() !== clean) return clean;
  const spaced = clean.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export const groupsOf = (key: string): string[] => GROUPS[key] ?? [];
