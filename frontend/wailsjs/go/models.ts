export namespace core {
	
	export class ActiveTerminalSessionSummary {
	    sessionId: string;
	    kind: string;
	    title: string;
	    hostId?: string;
	    startedAt: string;
	    bufferedBytes: number;
	    lastLine?: string;
	
	    static createFrom(source: any = {}) {
	        return new ActiveTerminalSessionSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.kind = source["kind"];
	        this.title = source["title"];
	        this.hostId = source["hostId"];
	        this.startedAt = source["startedAt"];
	        this.bufferedBytes = source["bufferedBytes"];
	        this.lastLine = source["lastLine"];
	    }
	}
	export class ApiAiChatMessage {
	    role: string;
	    content: string;
	
	    static createFrom(source: any = {}) {
	        return new ApiAiChatMessage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.role = source["role"];
	        this.content = source["content"];
	    }
	}
	export class ApiAuthConfig {
	    type: string;
	    token?: string;
	    username?: string;
	    password?: string;
	    headerName?: string;
	    headerValue?: string;
	    credentialId?: string;
	    identityId?: string;
	
	    static createFrom(source: any = {}) {
	        return new ApiAuthConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.type = source["type"];
	        this.token = source["token"];
	        this.username = source["username"];
	        this.password = source["password"];
	        this.headerName = source["headerName"];
	        this.headerValue = source["headerValue"];
	        this.credentialId = source["credentialId"];
	        this.identityId = source["identityId"];
	    }
	}
	export class ApiAiChatRequest {
	    streamId?: string;
	    provider: string;
	    endpointUrl: string;
	    model: string;
	    auth: ApiAuthConfig;
	    routeId?: string;
	    tlsSkipVerify?: boolean;
	    temperature?: number;
	    maxTokens?: number;
	    messages: ApiAiChatMessage[];
	    stream: boolean;
	    timeoutSec?: number;
	
	    static createFrom(source: any = {}) {
	        return new ApiAiChatRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.streamId = source["streamId"];
	        this.provider = source["provider"];
	        this.endpointUrl = source["endpointUrl"];
	        this.model = source["model"];
	        this.auth = this.convertValues(source["auth"], ApiAuthConfig);
	        this.routeId = source["routeId"];
	        this.tlsSkipVerify = source["tlsSkipVerify"];
	        this.temperature = source["temperature"];
	        this.maxTokens = source["maxTokens"];
	        this.messages = this.convertValues(source["messages"], ApiAiChatMessage);
	        this.stream = source["stream"];
	        this.timeoutSec = source["timeoutSec"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ApiAiChatResult {
	    streamId: string;
	    reply: string;
	    model?: string;
	    promptTokens?: number;
	    completionTokens?: number;
	    rawRequestJson?: string;
	    rawResponse?: string;
	    statusCode: number;
	    durationMs: number;
	    routeUsed?: string;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new ApiAiChatResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.streamId = source["streamId"];
	        this.reply = source["reply"];
	        this.model = source["model"];
	        this.promptTokens = source["promptTokens"];
	        this.completionTokens = source["completionTokens"];
	        this.rawRequestJson = source["rawRequestJson"];
	        this.rawResponse = source["rawResponse"];
	        this.statusCode = source["statusCode"];
	        this.durationMs = source["durationMs"];
	        this.routeUsed = source["routeUsed"];
	        this.error = source["error"];
	    }
	}
	
	export class ApiDecodedPayload {
	    input: string;
	    format: string;
	    decoded: string;
	    jwtHeader?: string;
	    jwtClaims?: string;
	    jwtAlg?: string;
	    jwtExpired?: boolean;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new ApiDecodedPayload(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.input = source["input"];
	        this.format = source["format"];
	        this.decoded = source["decoded"];
	        this.jwtHeader = source["jwtHeader"];
	        this.jwtClaims = source["jwtClaims"];
	        this.jwtAlg = source["jwtAlg"];
	        this.jwtExpired = source["jwtExpired"];
	        this.error = source["error"];
	    }
	}
	export class ApiKeyValue {
	    key: string;
	    value: string;
	    enabled: boolean;
	    isSecret?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ApiKeyValue(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key = source["key"];
	        this.value = source["value"];
	        this.enabled = source["enabled"];
	        this.isSecret = source["isSecret"];
	    }
	}
	export class ApiEnvironment {
	    id: string;
	    engagementId?: string;
	    name: string;
	    variables?: ApiKeyValue[];
	    updatedAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new ApiEnvironment(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.name = source["name"];
	        this.variables = this.convertValues(source["variables"], ApiKeyValue);
	        this.updatedAt = source["updatedAt"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ApiRequestItem {
	    id: string;
	    engagementId?: string;
	    collectionName?: string;
	    name: string;
	    method: string;
	    url: string;
	    params?: ApiKeyValue[];
	    headers?: ApiKeyValue[];
	    auth: ApiAuthConfig;
	    bodyType: string;
	    body?: string;
	    fileUploadPath?: string;
	    fileUploadField?: string;
	    rawMode?: boolean;
	    rawRequest?: string;
	    routeId?: string;
	    timeoutSec?: number;
	    followRedirects: boolean;
	    useCookieJar: boolean;
	    tlsSkipVerify?: boolean;
	    tags?: string[];
	    updatedAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new ApiRequestItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.collectionName = source["collectionName"];
	        this.name = source["name"];
	        this.method = source["method"];
	        this.url = source["url"];
	        this.params = this.convertValues(source["params"], ApiKeyValue);
	        this.headers = this.convertValues(source["headers"], ApiKeyValue);
	        this.auth = this.convertValues(source["auth"], ApiAuthConfig);
	        this.bodyType = source["bodyType"];
	        this.body = source["body"];
	        this.fileUploadPath = source["fileUploadPath"];
	        this.fileUploadField = source["fileUploadField"];
	        this.rawMode = source["rawMode"];
	        this.rawRequest = source["rawRequest"];
	        this.routeId = source["routeId"];
	        this.timeoutSec = source["timeoutSec"];
	        this.followRedirects = source["followRedirects"];
	        this.useCookieJar = source["useCookieJar"];
	        this.tlsSkipVerify = source["tlsSkipVerify"];
	        this.tags = source["tags"];
	        this.updatedAt = source["updatedAt"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ApiExecuteRequest {
	    executionId?: string;
	    sessionId?: string;
	    envId?: string;
	    request: ApiRequestItem;
	    variables?: ApiKeyValue[];
	
	    static createFrom(source: any = {}) {
	        return new ApiExecuteRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.executionId = source["executionId"];
	        this.sessionId = source["sessionId"];
	        this.envId = source["envId"];
	        this.request = this.convertValues(source["request"], ApiRequestItem);
	        this.variables = this.convertValues(source["variables"], ApiKeyValue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ApiReplayBatchRequest {
	    executionId?: string;
	    sessionId?: string;
	    engagementId?: string;
	    envId?: string;
	    request: ApiRequestItem;
	    variables?: ApiKeyValue[];
	    payloads: string[];
	    delayMs?: number;
	
	    static createFrom(source: any = {}) {
	        return new ApiReplayBatchRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.executionId = source["executionId"];
	        this.sessionId = source["sessionId"];
	        this.engagementId = source["engagementId"];
	        this.envId = source["envId"];
	        this.request = this.convertValues(source["request"], ApiRequestItem);
	        this.variables = this.convertValues(source["variables"], ApiKeyValue);
	        this.payloads = source["payloads"];
	        this.delayMs = source["delayMs"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ApiTimingInfo {
	    dialMs: number;
	    tlsMs: number;
	    ttfbMs: number;
	    totalMs: number;
	
	    static createFrom(source: any = {}) {
	        return new ApiTimingInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.dialMs = source["dialMs"];
	        this.tlsMs = source["tlsMs"];
	        this.ttfbMs = source["ttfbMs"];
	        this.totalMs = source["totalMs"];
	    }
	}
	export class ApiTlsInfo {
	    version?: string;
	    cipherSuite?: string;
	    serverName?: string;
	    subject?: string;
	    issuer?: string;
	    dnsNames?: string[];
	    notAfter?: string;
	    verified: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ApiTlsInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.version = source["version"];
	        this.cipherSuite = source["cipherSuite"];
	        this.serverName = source["serverName"];
	        this.subject = source["subject"];
	        this.issuer = source["issuer"];
	        this.dnsNames = source["dnsNames"];
	        this.notAfter = source["notAfter"];
	        this.verified = source["verified"];
	    }
	}
	export class ApiResponse {
	    requestId?: string;
	    statusCode: number;
	    status: string;
	    proto?: string;
	    headers?: Record<string, Array<string>>;
	    rawHeaders?: string;
	    body: string;
	    bodyBase64?: string;
	    isBinary?: boolean;
	    sizeBytes: number;
	    truncated?: boolean;
	    contentType?: string;
	    effectiveUrl?: string;
	    routeUsed?: string;
	    tls?: ApiTlsInfo;
	    timing: ApiTimingInfo;
	    redirectChain?: string[];
	    cookies?: string[];
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new ApiResponse(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.requestId = source["requestId"];
	        this.statusCode = source["statusCode"];
	        this.status = source["status"];
	        this.proto = source["proto"];
	        this.headers = source["headers"];
	        this.rawHeaders = source["rawHeaders"];
	        this.body = source["body"];
	        this.bodyBase64 = source["bodyBase64"];
	        this.isBinary = source["isBinary"];
	        this.sizeBytes = source["sizeBytes"];
	        this.truncated = source["truncated"];
	        this.contentType = source["contentType"];
	        this.effectiveUrl = source["effectiveUrl"];
	        this.routeUsed = source["routeUsed"];
	        this.tls = this.convertValues(source["tls"], ApiTlsInfo);
	        this.timing = this.convertValues(source["timing"], ApiTimingInfo);
	        this.redirectChain = source["redirectChain"];
	        this.cookies = source["cookies"];
	        this.error = source["error"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ApiReplayEntryResult {
	    index: number;
	    payload: string;
	    statusCode: number;
	    status: string;
	    sizeBytes: number;
	    totalMs: number;
	    routeUsed?: string;
	    error?: string;
	    response?: ApiResponse;
	
	    static createFrom(source: any = {}) {
	        return new ApiReplayEntryResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.index = source["index"];
	        this.payload = source["payload"];
	        this.statusCode = source["statusCode"];
	        this.status = source["status"];
	        this.sizeBytes = source["sizeBytes"];
	        this.totalMs = source["totalMs"];
	        this.routeUsed = source["routeUsed"];
	        this.error = source["error"];
	        this.response = this.convertValues(source["response"], ApiResponse);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ApiReplayBatchResult {
	    executionId: string;
	    total: number;
	    completed: number;
	    aborted?: boolean;
	    lockoutWarning?: string;
	    results: ApiReplayEntryResult[];
	
	    static createFrom(source: any = {}) {
	        return new ApiReplayBatchResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.executionId = source["executionId"];
	        this.total = source["total"];
	        this.completed = source["completed"];
	        this.aborted = source["aborted"];
	        this.lockoutWarning = source["lockoutWarning"];
	        this.results = this.convertValues(source["results"], ApiReplayEntryResult);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	
	export class ApiResponseDiffLine {
	    kind: string;
	    text: string;
	
	    static createFrom(source: any = {}) {
	        return new ApiResponseDiffLine(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.text = source["text"];
	    }
	}
	export class ApiResponseDiff {
	    statusDelta: string;
	    sizeDelta: number;
	    timeDeltaMs: number;
	    headerLines: ApiResponseDiffLine[];
	    bodyLines: ApiResponseDiffLine[];
	
	    static createFrom(source: any = {}) {
	        return new ApiResponseDiff(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.statusDelta = source["statusDelta"];
	        this.sizeDelta = source["sizeDelta"];
	        this.timeDeltaMs = source["timeDeltaMs"];
	        this.headerLines = this.convertValues(source["headerLines"], ApiResponseDiffLine);
	        this.bodyLines = this.convertValues(source["bodyLines"], ApiResponseDiffLine);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ApiRouteOption {
	    id: string;
	    label: string;
	    kind: string;
	    endpoint?: string;
	    active: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ApiRouteOption(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.kind = source["kind"];
	        this.endpoint = source["endpoint"];
	        this.active = source["active"];
	    }
	}
	
	
	export class ApiWsConnectRequest {
	    sessionId?: string;
	    url: string;
	    headers?: ApiKeyValue[];
	    auth: ApiAuthConfig;
	    subprotocols?: string[];
	    routeId?: string;
	    tlsSkipVerify?: boolean;
	    timeoutSec?: number;
	    variables?: ApiKeyValue[];
	
	    static createFrom(source: any = {}) {
	        return new ApiWsConnectRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.url = source["url"];
	        this.headers = this.convertValues(source["headers"], ApiKeyValue);
	        this.auth = this.convertValues(source["auth"], ApiAuthConfig);
	        this.subprotocols = source["subprotocols"];
	        this.routeId = source["routeId"];
	        this.tlsSkipVerify = source["tlsSkipVerify"];
	        this.timeoutSec = source["timeoutSec"];
	        this.variables = this.convertValues(source["variables"], ApiKeyValue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ApiWsConnectResult {
	    sessionId: string;
	    effectiveUrl?: string;
	    subprotocol?: string;
	    statusCode: number;
	    responseHeaders?: string;
	    routeUsed?: string;
	    durationMs: number;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new ApiWsConnectResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.effectiveUrl = source["effectiveUrl"];
	        this.subprotocol = source["subprotocol"];
	        this.statusCode = source["statusCode"];
	        this.responseHeaders = source["responseHeaders"];
	        this.routeUsed = source["routeUsed"];
	        this.durationMs = source["durationMs"];
	        this.error = source["error"];
	    }
	}
	export class ApiWsSendRequest {
	    sessionId: string;
	    frameType: string;
	    payload: string;
	    variables?: ApiKeyValue[];
	
	    static createFrom(source: any = {}) {
	        return new ApiWsSendRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.frameType = source["frameType"];
	        this.payload = source["payload"];
	        this.variables = this.convertValues(source["variables"], ApiKeyValue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class AppStatus {
	    name: string;
	    version: string;
	    milestone: string;
	    vaultLocked: boolean;
	    vaultInitialized: boolean;
	    passwordless: boolean;
	    quickUnlockReady: boolean;
	
	    static createFrom(source: any = {}) {
	        return new AppStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.version = source["version"];
	        this.milestone = source["milestone"];
	        this.vaultLocked = source["vaultLocked"];
	        this.vaultInitialized = source["vaultInitialized"];
	        this.passwordless = source["passwordless"];
	        this.quickUnlockReady = source["quickUnlockReady"];
	    }
	}
	export class BadCharArrayResult {
	    startByte: number;
	    endByte: number;
	    excludedHex: string[];
	    byteCount: number;
	    dslExpr: string;
	    hexSpaced: string;
	    rawHex: string;
	    excludedLabel: string;
	
	    static createFrom(source: any = {}) {
	        return new BadCharArrayResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.startByte = source["startByte"];
	        this.endByte = source["endByte"];
	        this.excludedHex = source["excludedHex"];
	        this.byteCount = source["byteCount"];
	        this.dslExpr = source["dslExpr"];
	        this.hexSpaced = source["hexSpaced"];
	        this.rawHex = source["rawHex"];
	        this.excludedLabel = source["excludedLabel"];
	    }
	}
	export class BadCharMismatch {
	    index: number;
	    expected: string;
	    observed: string;
	    kind: string;
	
	    static createFrom(source: any = {}) {
	        return new BadCharMismatch(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.index = source["index"];
	        this.expected = source["expected"];
	        this.observed = source["observed"];
	        this.kind = source["kind"];
	    }
	}
	export class BadCharCompareResult {
	    expectedCount: number;
	    observedCount: number;
	    matchedCount: number;
	    clean: boolean;
	    startOffset: number;
	    mismatches: BadCharMismatch[];
	    suspectedHex: string[];
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new BadCharCompareResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.expectedCount = source["expectedCount"];
	        this.observedCount = source["observedCount"];
	        this.matchedCount = source["matchedCount"];
	        this.clean = source["clean"];
	        this.startOffset = source["startOffset"];
	        this.mismatches = this.convertValues(source["mismatches"], BadCharMismatch);
	        this.suspectedHex = source["suspectedHex"];
	        this.summary = source["summary"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class BleDeviceEntry {
	    address: string;
	    name: string;
	    rssi: number;
	    addressType?: string;
	    connectable: boolean;
	    manufacturer?: string;
	    serviceUuids?: string[];
	    lastSeen?: string;
	    source?: string;
	
	    static createFrom(source: any = {}) {
	        return new BleDeviceEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.address = source["address"];
	        this.name = source["name"];
	        this.rssi = source["rssi"];
	        this.addressType = source["addressType"];
	        this.connectable = source["connectable"];
	        this.manufacturer = source["manufacturer"];
	        this.serviceUuids = source["serviceUuids"];
	        this.lastSeen = source["lastSeen"];
	        this.source = source["source"];
	    }
	}
	export class BleGattCharacteristic {
	    serviceUuid: string;
	    charUuid: string;
	    knownName?: string;
	    properties: string[];
	    valueHex?: string;
	    valueAscii?: string;
	
	    static createFrom(source: any = {}) {
	        return new BleGattCharacteristic(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.serviceUuid = source["serviceUuid"];
	        this.charUuid = source["charUuid"];
	        this.knownName = source["knownName"];
	        this.properties = source["properties"];
	        this.valueHex = source["valueHex"];
	        this.valueAscii = source["valueAscii"];
	    }
	}
	export class BleGattWriteRequest {
	    address: string;
	    serviceUuid: string;
	    charUuid: string;
	    valueHex: string;
	    confirmWrite: boolean;
	
	    static createFrom(source: any = {}) {
	        return new BleGattWriteRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.address = source["address"];
	        this.serviceUuid = source["serviceUuid"];
	        this.charUuid = source["charUuid"];
	        this.valueHex = source["valueHex"];
	        this.confirmWrite = source["confirmWrite"];
	    }
	}
	export class BoardPinoutProfile {
	    id: string;
	    name: string;
	    boardId: string;
	    pins: Record<string, number>;
	    updatedAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new BoardPinoutProfile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.boardId = source["boardId"];
	        this.pins = source["pins"];
	        this.updatedAt = source["updatedAt"];
	    }
	}
	export class BoardSpec {
	    id: string;
	    name: string;
	    architecture: string;
	    logicVoltage: string;
	    flashSummary: string;
	    flashMethod: string;
	    flashNotes: string;
	    slotCapacity: number;
	    minGpio: number;
	    maxGpio: number;
	    inputOnlyPins?: number[];
	    reservedPins?: number[];
	    strappingPins?: number[];
	    supportedModules: string[];
	    defaultPins: Record<string, number>;
	
	    static createFrom(source: any = {}) {
	        return new BoardSpec(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.architecture = source["architecture"];
	        this.logicVoltage = source["logicVoltage"];
	        this.flashSummary = source["flashSummary"];
	        this.flashMethod = source["flashMethod"];
	        this.flashNotes = source["flashNotes"];
	        this.slotCapacity = source["slotCapacity"];
	        this.minGpio = source["minGpio"];
	        this.maxGpio = source["maxGpio"];
	        this.inputOnlyPins = source["inputOnlyPins"];
	        this.reservedPins = source["reservedPins"];
	        this.strappingPins = source["strappingPins"];
	        this.supportedModules = source["supportedModules"];
	        this.defaultPins = source["defaultPins"];
	    }
	}
	export class BusI2CDevice {
	    address: number;
	    addressHex: string;
	    knownChip?: string;
	
	    static createFrom(source: any = {}) {
	        return new BusI2CDevice(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.address = source["address"];
	        this.addressHex = source["addressHex"];
	        this.knownChip = source["knownChip"];
	    }
	}
	export class BusI2CScanResult {
	    boardId?: string;
	    sdaPin: number;
	    sclPin: number;
	    clockHz: number;
	    devices: BusI2CDevice[];
	    scannedAt: string;
	
	    static createFrom(source: any = {}) {
	        return new BusI2CScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.boardId = source["boardId"];
	        this.sdaPin = source["sdaPin"];
	        this.sclPin = source["sclPin"];
	        this.clockHz = source["clockHz"];
	        this.devices = this.convertValues(source["devices"], BusI2CDevice);
	        this.scannedAt = source["scannedAt"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class BusI2CXferRequest {
	    address: number;
	    writeHex?: string;
	    readLen: number;
	    clockHz: number;
	
	    static createFrom(source: any = {}) {
	        return new BusI2CXferRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.address = source["address"];
	        this.writeHex = source["writeHex"];
	        this.readLen = source["readLen"];
	        this.clockHz = source["clockHz"];
	    }
	}
	export class BusI2CXferResult {
	    addressHex: string;
	    txHex: string;
	    rxHex: string;
	    rxAscii: string;
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new BusI2CXferResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.addressHex = source["addressHex"];
	        this.txHex = source["txHex"];
	        this.rxHex = source["rxHex"];
	        this.rxAscii = source["rxAscii"];
	        this.summary = source["summary"];
	    }
	}
	export class BusOneWireDevice {
	    romHex: string;
	    familyCode: number;
	    familyHex: string;
	    serialHex: string;
	    knownDevice: string;
	    crcOk: boolean;
	
	    static createFrom(source: any = {}) {
	        return new BusOneWireDevice(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.romHex = source["romHex"];
	        this.familyCode = source["familyCode"];
	        this.familyHex = source["familyHex"];
	        this.serialHex = source["serialHex"];
	        this.knownDevice = source["knownDevice"];
	        this.crcOk = source["crcOk"];
	    }
	}
	export class BusOneWireScanResult {
	    boardId?: string;
	    pin: number;
	    devices: BusOneWireDevice[];
	    scannedAt: string;
	
	    static createFrom(source: any = {}) {
	        return new BusOneWireScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.boardId = source["boardId"];
	        this.pin = source["pin"];
	        this.devices = this.convertValues(source["devices"], BusOneWireDevice);
	        this.scannedAt = source["scannedAt"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class BusSpiTransferRequest {
	    txHex: string;
	    clockHz?: number;
	    mode?: number;
	    csPin?: number;
	
	    static createFrom(source: any = {}) {
	        return new BusSpiTransferRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.txHex = source["txHex"];
	        this.clockHz = source["clockHz"];
	        this.mode = source["mode"];
	        this.csPin = source["csPin"];
	    }
	}
	export class BusSpiTransferResult {
	    txHex: string;
	    rxHex: string;
	    length: number;
	    summary?: string;
	
	    static createFrom(source: any = {}) {
	        return new BusSpiTransferResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.txHex = source["txHex"];
	        this.rxHex = source["rxHex"];
	        this.length = source["length"];
	        this.summary = source["summary"];
	    }
	}
	export class BusUartXferRequest {
	    txHex?: string;
	    txText?: string;
	    baudRate: number;
	    timeoutMs: number;
	
	    static createFrom(source: any = {}) {
	        return new BusUartXferRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.txHex = source["txHex"];
	        this.txText = source["txText"];
	        this.baudRate = source["baudRate"];
	        this.timeoutMs = source["timeoutMs"];
	    }
	}
	export class BusUartXferResult {
	    baudRate: number;
	    txHex: string;
	    rxHex: string;
	    rxAscii: string;
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new BusUartXferResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.baudRate = source["baudRate"];
	        this.txHex = source["txHex"];
	        this.rxHex = source["rxHex"];
	        this.rxAscii = source["rxAscii"];
	        this.summary = source["summary"];
	    }
	}
	export class CleanupItem {
	    id: string;
	    engagementId: string;
	    hostId?: string;
	    category: string;
	    location: string;
	    description: string;
	    revertCommand?: string;
	    status: string;
	    // Go type: time
	    createdAt: any;
	    // Go type: time
	    revertedAt?: any;
	
	    static createFrom(source: any = {}) {
	        return new CleanupItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.hostId = source["hostId"];
	        this.category = source["category"];
	        this.location = source["location"];
	        this.description = source["description"];
	        this.revertCommand = source["revertCommand"];
	        this.status = source["status"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
	        this.revertedAt = this.convertValues(source["revertedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CollectorConfig {
	    autoStartNoUsbMs: number;
	    subGhzEnabled: boolean;
	    subGhzFreqsMHz: number[];
	    subGhzDwellMs: number;
	    subGhzRssiSquelch: number;
	    subGhzMinEdges: number;
	    subGhzSilenceMs: number;
	    subGhzModulation: string;
	    irEnabled: boolean;
	    loRaEnabled: boolean;
	    loRaFreqMHz: number;
	    loRaSF: number;
	    rfidNfcEnabled: boolean;
	    wifiIntervalSec: number;
	
	    static createFrom(source: any = {}) {
	        return new CollectorConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.autoStartNoUsbMs = source["autoStartNoUsbMs"];
	        this.subGhzEnabled = source["subGhzEnabled"];
	        this.subGhzFreqsMHz = source["subGhzFreqsMHz"];
	        this.subGhzDwellMs = source["subGhzDwellMs"];
	        this.subGhzRssiSquelch = source["subGhzRssiSquelch"];
	        this.subGhzMinEdges = source["subGhzMinEdges"];
	        this.subGhzSilenceMs = source["subGhzSilenceMs"];
	        this.subGhzModulation = source["subGhzModulation"];
	        this.irEnabled = source["irEnabled"];
	        this.loRaEnabled = source["loRaEnabled"];
	        this.loRaFreqMHz = source["loRaFreqMHz"];
	        this.loRaSF = source["loRaSF"];
	        this.rfidNfcEnabled = source["rfidNfcEnabled"];
	        this.wifiIntervalSec = source["wifiIntervalSec"];
	    }
	}
	export class CollectorCounts {
	    subghz: number;
	    ir: number;
	    lora: number;
	    rfid: number;
	    wifi: number;
	
	    static createFrom(source: any = {}) {
	        return new CollectorCounts(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.subghz = source["subghz"];
	        this.ir = source["ir"];
	        this.lora = source["lora"];
	        this.rfid = source["rfid"];
	        this.wifi = source["wifi"];
	    }
	}
	export class SignalCapture {
	    id: string;
	    kind: string;
	    name: string;
	    capturedAt: string;
	    boardId?: string;
	    source?: string;
	    protocol?: string;
	    address?: string;
	    command?: string;
	    rawHex?: string;
	    carrierHz?: number;
	    frequencyMHz?: number;
	    modulation?: string;
	    rssi?: number;
	    rawTimingsUs?: number[];
	    durationMs?: number;
	    pulseCount?: number;
	    metadata?: Record<string, string>;
	
	    static createFrom(source: any = {}) {
	        return new SignalCapture(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.kind = source["kind"];
	        this.name = source["name"];
	        this.capturedAt = source["capturedAt"];
	        this.boardId = source["boardId"];
	        this.source = source["source"];
	        this.protocol = source["protocol"];
	        this.address = source["address"];
	        this.command = source["command"];
	        this.rawHex = source["rawHex"];
	        this.carrierHz = source["carrierHz"];
	        this.frequencyMHz = source["frequencyMHz"];
	        this.modulation = source["modulation"];
	        this.rssi = source["rssi"];
	        this.rawTimingsUs = source["rawTimingsUs"];
	        this.durationMs = source["durationMs"];
	        this.pulseCount = source["pulseCount"];
	        this.metadata = source["metadata"];
	    }
	}
	export class CollectorImportResult {
	    path: string;
	    kind: string;
	    captures?: SignalCapture[];
	    rawText?: string;
	    records: number;
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new CollectorImportResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.kind = source["kind"];
	        this.captures = this.convertValues(source["captures"], SignalCapture);
	        this.rawText = source["rawText"];
	        this.records = source["records"];
	        this.summary = source["summary"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CollectorSdEntry {
	    name: string;
	    path: string;
	    size: number;
	    isDir: boolean;
	    category?: string;
	
	    static createFrom(source: any = {}) {
	        return new CollectorSdEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.path = source["path"];
	        this.size = source["size"];
	        this.isDir = source["isDir"];
	        this.category = source["category"];
	    }
	}
	export class CollectorStatus {
	    supported: boolean;
	    active: boolean;
	    mode: string;
	    sdMounted: boolean;
	    sdCsPin: number;
	    freeMB: number;
	    totalMB: number;
	    activeSession: string;
	    counts: CollectorCounts;
	    config: CollectorConfig;
	    lastError?: string;
	
	    static createFrom(source: any = {}) {
	        return new CollectorStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.supported = source["supported"];
	        this.active = source["active"];
	        this.mode = source["mode"];
	        this.sdMounted = source["sdMounted"];
	        this.sdCsPin = source["sdCsPin"];
	        this.freeMB = source["freeMB"];
	        this.totalMB = source["totalMB"];
	        this.activeSession = source["activeSession"];
	        this.counts = this.convertValues(source["counts"], CollectorCounts);
	        this.config = this.convertValues(source["config"], CollectorConfig);
	        this.lastError = source["lastError"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class QuickConnectTarget {
	    user: string;
	    address: string;
	    port: number;
	    display: string;
	
	    static createFrom(source: any = {}) {
	        return new QuickConnectTarget(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.user = source["user"];
	        this.address = source["address"];
	        this.port = source["port"];
	        this.display = source["display"];
	    }
	}
	export class HostSummary {
	    id: string;
	    label: string;
	    address: string;
	    effectivePort: number;
	    effectiveUser: string;
	    initialDir?: string;
	    keepaliveSecs: number;
	    groupId: string;
	    identityId: string;
	    tags: string[];
	    jumpChain: string[];
	    proxyProfileId?: string;
	    proxyCommand?: string;
	    color: string;
	    favorite: boolean;
	    sessionLogging: boolean;
	    engagementId?: string;
	    fqdn?: string;
	    domain?: string;
	    secondaryIps?: string[];
	    os?: string;
	    role?: string;
	    roles?: string[];
	    compromiseStatus?: string;
	    zoneId?: string;
	    summaryNote?: string;
	    assetOnly?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new HostSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.address = source["address"];
	        this.effectivePort = source["effectivePort"];
	        this.effectiveUser = source["effectiveUser"];
	        this.initialDir = source["initialDir"];
	        this.keepaliveSecs = source["keepaliveSecs"];
	        this.groupId = source["groupId"];
	        this.identityId = source["identityId"];
	        this.tags = source["tags"];
	        this.jumpChain = source["jumpChain"];
	        this.proxyProfileId = source["proxyProfileId"];
	        this.proxyCommand = source["proxyCommand"];
	        this.color = source["color"];
	        this.favorite = source["favorite"];
	        this.sessionLogging = source["sessionLogging"];
	        this.engagementId = source["engagementId"];
	        this.fqdn = source["fqdn"];
	        this.domain = source["domain"];
	        this.secondaryIps = source["secondaryIps"];
	        this.os = source["os"];
	        this.role = source["role"];
	        this.roles = source["roles"];
	        this.compromiseStatus = source["compromiseStatus"];
	        this.zoneId = source["zoneId"];
	        this.summaryNote = source["summaryNote"];
	        this.assetOnly = source["assetOnly"];
	    }
	}
	export class HostSearchResult {
	    host: HostSummary;
	    score: number;
	    matchedFields: string[];
	
	    static createFrom(source: any = {}) {
	        return new HostSearchResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.host = this.convertValues(source["host"], HostSummary);
	        this.score = source["score"];
	        this.matchedFields = source["matchedFields"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CommandPaletteResponse {
	    query: string;
	    hostResults: HostSearchResult[];
	    quickConnect?: QuickConnectTarget;
	
	    static createFrom(source: any = {}) {
	        return new CommandPaletteResponse(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.query = source["query"];
	        this.hostResults = this.convertValues(source["hostResults"], HostSearchResult);
	        this.quickConnect = this.convertValues(source["quickConnect"], QuickConnectTarget);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TerminalSize {
	    cols: number;
	    rows: number;
	
	    static createFrom(source: any = {}) {
	        return new TerminalSize(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.cols = source["cols"];
	        this.rows = source["rows"];
	    }
	}
	export class ConnectRequest {
	    address: string;
	    port: number;
	    username: string;
	    password: string;
	    keyId?: string;
	    privateKey: string;
	    passphrase: string;
	    useAgent?: boolean;
	    proxyProfileId?: string;
	    proxyJump?: string;
	    proxyCommand?: string;
	    size: TerminalSize;
	
	    static createFrom(source: any = {}) {
	        return new ConnectRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.address = source["address"];
	        this.port = source["port"];
	        this.username = source["username"];
	        this.password = source["password"];
	        this.keyId = source["keyId"];
	        this.privateKey = source["privateKey"];
	        this.passphrase = source["passphrase"];
	        this.useAgent = source["useAgent"];
	        this.proxyProfileId = source["proxyProfileId"];
	        this.proxyJump = source["proxyJump"];
	        this.proxyCommand = source["proxyCommand"];
	        this.size = this.convertValues(source["size"], TerminalSize);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CredentialEntry {
	    id: string;
	    engagementId: string;
	    category: string;
	    label: string;
	    username: string;
	    secret: string;
	    realm?: string;
	    hostId?: string;
	    source?: string;
	    notes?: string;
	    // Go type: time
	    capturedAt: any;
	    tags?: string[];
	
	    static createFrom(source: any = {}) {
	        return new CredentialEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.category = source["category"];
	        this.label = source["label"];
	        this.username = source["username"];
	        this.secret = source["secret"];
	        this.realm = source["realm"];
	        this.hostId = source["hostId"];
	        this.source = source["source"];
	        this.notes = source["notes"];
	        this.capturedAt = this.convertValues(source["capturedAt"], null);
	        this.tags = source["tags"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CvssScoreResult {
	    version: string;
	    score: number;
	    vector: string;
	    severity: string;
	
	    static createFrom(source: any = {}) {
	        return new CvssScoreResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.version = source["version"];
	        this.score = source["score"];
	        this.vector = source["vector"];
	        this.severity = source["severity"];
	    }
	}
	export class CvssV31Input {
	    av: string;
	    ac: string;
	    pr: string;
	    ui: string;
	    s: string;
	    c: string;
	    i: string;
	    a: string;
	
	    static createFrom(source: any = {}) {
	        return new CvssV31Input(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.av = source["av"];
	        this.ac = source["ac"];
	        this.pr = source["pr"];
	        this.ui = source["ui"];
	        this.s = source["s"];
	        this.c = source["c"];
	        this.i = source["i"];
	        this.a = source["a"];
	    }
	}
	export class CvssV40Input {
	    av: string;
	    ac: string;
	    at: string;
	    pr: string;
	    ui: string;
	    vc: string;
	    vi: string;
	    va: string;
	    sc: string;
	    si: string;
	    sa: string;
	    e?: string;
	
	    static createFrom(source: any = {}) {
	        return new CvssV40Input(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.av = source["av"];
	        this.ac = source["ac"];
	        this.at = source["at"];
	        this.pr = source["pr"];
	        this.ui = source["ui"];
	        this.vc = source["vc"];
	        this.vi = source["vi"];
	        this.va = source["va"];
	        this.sc = source["sc"];
	        this.si = source["si"];
	        this.sa = source["sa"];
	        this.e = source["e"];
	    }
	}
	export class DaemonSshTargetSummary {
	    kind: string;
	    id: string;
	    label: string;
	    address: string;
	    port: number;
	    username: string;
	
	    static createFrom(source: any = {}) {
	        return new DaemonSshTargetSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.id = source["id"];
	        this.label = source["label"];
	        this.address = source["address"];
	        this.port = source["port"];
	        this.username = source["username"];
	    }
	}
	export class DaemonTunnelInfo {
	    id: string;
	    label: string;
	    kind: string;
	    localAddr: string;
	    localPort: number;
	    remoteAddr?: string;
	    remotePort?: number;
	    status: string;
	    activeConns: number;
	    bytesIn: number;
	    bytesOut: number;
	    startedAt: string;
	    errorMsg?: string;
	
	    static createFrom(source: any = {}) {
	        return new DaemonTunnelInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.kind = source["kind"];
	        this.localAddr = source["localAddr"];
	        this.localPort = source["localPort"];
	        this.remoteAddr = source["remoteAddr"];
	        this.remotePort = source["remotePort"];
	        this.status = source["status"];
	        this.activeConns = source["activeConns"];
	        this.bytesIn = source["bytesIn"];
	        this.bytesOut = source["bytesOut"];
	        this.startedAt = source["startedAt"];
	        this.errorMsg = source["errorMsg"];
	    }
	}
	export class DaemonTunnelSpec {
	    id?: string;
	    label?: string;
	    kind: string;
	    localAddr?: string;
	    localPort: number;
	    remoteAddr?: string;
	    remotePort?: number;
	
	    static createFrom(source: any = {}) {
	        return new DaemonTunnelSpec(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.kind = source["kind"];
	        this.localAddr = source["localAddr"];
	        this.localPort = source["localPort"];
	        this.remoteAddr = source["remoteAddr"];
	        this.remotePort = source["remotePort"];
	    }
	}
	export class DeckSlotSummary {
	    slot: number;
	    occupied: boolean;
	    name?: string;
	    kind?: string;
	    triggerMode?: string;
	    intervalSec?: number;
	    sizeBytes?: number;
	
	    static createFrom(source: any = {}) {
	        return new DeckSlotSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.slot = source["slot"];
	        this.occupied = source["occupied"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.triggerMode = source["triggerMode"];
	        this.intervalSec = source["intervalSec"];
	        this.sizeBytes = source["sizeBytes"];
	    }
	}
	export class DeckDeviceInfo {
	    connected: boolean;
	    port?: string;
	    baudRate?: number;
	    boardId?: string;
	    boardName?: string;
	    firmwareVersion?: string;
	    protocolVersion?: string;
	    modules?: string[];
	    pins?: Record<string, number>;
	    slotCapacity: number;
	    slots?: DeckSlotSummary[];
	    captureActive: boolean;
	    captureKind?: string;
	    lastHeartbeat?: string;
	    simulated?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new DeckDeviceInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connected = source["connected"];
	        this.port = source["port"];
	        this.baudRate = source["baudRate"];
	        this.boardId = source["boardId"];
	        this.boardName = source["boardName"];
	        this.firmwareVersion = source["firmwareVersion"];
	        this.protocolVersion = source["protocolVersion"];
	        this.modules = source["modules"];
	        this.pins = source["pins"];
	        this.slotCapacity = source["slotCapacity"];
	        this.slots = this.convertValues(source["slots"], DeckSlotSummary);
	        this.captureActive = source["captureActive"];
	        this.captureKind = source["captureKind"];
	        this.lastHeartbeat = source["lastHeartbeat"];
	        this.simulated = source["simulated"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class DecodedBusFrame {
	    protocol: string;
	    channel: number;
	    startSample: number;
	    endSample: number;
	    label: string;
	    hexValue?: string;
	    kind?: string;
	
	    static createFrom(source: any = {}) {
	        return new DecodedBusFrame(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.protocol = source["protocol"];
	        this.channel = source["channel"];
	        this.startSample = source["startSample"];
	        this.endSample = source["endSample"];
	        this.label = source["label"];
	        this.hexValue = source["hexValue"];
	        this.kind = source["kind"];
	    }
	}
	export class EncodeMessageRequest {
	    carrier: string;
	    input: string;
	    inputFormat: string;
	    frequencyMHz: number;
	    bitUs: number;
	    addressHex: string;
	    ndefType: string;
	    name: string;
	
	    static createFrom(source: any = {}) {
	        return new EncodeMessageRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.carrier = source["carrier"];
	        this.input = source["input"];
	        this.inputFormat = source["inputFormat"];
	        this.frequencyMHz = source["frequencyMHz"];
	        this.bitUs = source["bitUs"];
	        this.addressHex = source["addressHex"];
	        this.ndefType = source["ndefType"];
	        this.name = source["name"];
	    }
	}
	export class EncodeMessageResult {
	    carrier: string;
	    byteCount: number;
	    hexPayload: string;
	    bitPreview: string;
	    summary: string;
	    capture?: SignalCapture;
	
	    static createFrom(source: any = {}) {
	        return new EncodeMessageResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.carrier = source["carrier"];
	        this.byteCount = source["byteCount"];
	        this.hexPayload = source["hexPayload"];
	        this.bitPreview = source["bitPreview"];
	        this.summary = source["summary"];
	        this.capture = this.convertValues(source["capture"], SignalCapture);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class LockoutPolicy {
	    maxAttemptsPerUser: number;
	    lockoutWindowMinutes: number;
	    enforceDelaySeconds: number;
	    warningThresholdPercent: number;
	
	    static createFrom(source: any = {}) {
	        return new LockoutPolicy(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.maxAttemptsPerUser = source["maxAttemptsPerUser"];
	        this.lockoutWindowMinutes = source["lockoutWindowMinutes"];
	        this.enforceDelaySeconds = source["enforceDelaySeconds"];
	        this.warningThresholdPercent = source["warningThresholdPercent"];
	    }
	}
	export class EngagementCustomField {
	    id: string;
	    key: string;
	    value: string;
	
	    static createFrom(source: any = {}) {
	        return new EngagementCustomField(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.key = source["key"];
	        this.value = source["value"];
	    }
	}
	export class TargetRange {
	    id: string;
	    label: string;
	    cidr: string;
	    notes?: string;
	    excluded?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new TargetRange(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.cidr = source["cidr"];
	        this.notes = source["notes"];
	        this.excluded = source["excluded"];
	    }
	}
	export class Engagement {
	    id: string;
	    name: string;
	    mode?: string;
	    scope: string;
	    primaryHostId?: string;
	    defaultDomain?: string;
	    scopeRanges?: TargetRange[];
	    customFields?: EngagementCustomField[];
	    activeTargetHostId?: string;
	    activeRangeId?: string;
	    timeframe: string;
	    lockoutPolicy: LockoutPolicy;
	    customCategories?: string[];
	    isActive: boolean;
	    // Go type: time
	    createdAt: any;
	    // Go type: time
	    updatedAt: any;
	
	    static createFrom(source: any = {}) {
	        return new Engagement(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.mode = source["mode"];
	        this.scope = source["scope"];
	        this.primaryHostId = source["primaryHostId"];
	        this.defaultDomain = source["defaultDomain"];
	        this.scopeRanges = this.convertValues(source["scopeRanges"], TargetRange);
	        this.customFields = this.convertValues(source["customFields"], EngagementCustomField);
	        this.activeTargetHostId = source["activeTargetHostId"];
	        this.activeRangeId = source["activeRangeId"];
	        this.timeframe = source["timeframe"];
	        this.lockoutPolicy = this.convertValues(source["lockoutPolicy"], LockoutPolicy);
	        this.customCategories = source["customCategories"];
	        this.isActive = source["isActive"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
	        this.updatedAt = this.convertValues(source["updatedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class TimelineEntry {
	    id: string;
	    engagementId: string;
	    // Go type: time
	    timestamp: any;
	    kind: string;
	    title: string;
	    details?: string;
	    hostId?: string;
	    findingId?: string;
	    auto?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new TimelineEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.timestamp = this.convertValues(source["timestamp"], null);
	        this.kind = source["kind"];
	        this.title = source["title"];
	        this.details = source["details"];
	        this.hostId = source["hostId"];
	        this.findingId = source["findingId"];
	        this.auto = source["auto"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ReportDraft {
	    id: string;
	    engagementId: string;
	    templateId?: string;
	    title?: string;
	    clientName?: string;
	    author?: string;
	    classification?: string;
	    assessmentType?: string;
	    overallRiskRating?: string;
	    executiveSummary?: string;
	    businessImpact?: string;
	    methodologyText?: string;
	    scopeNotes?: string;
	    outOfScopeNotes?: string;
	    attackNarrative?: string;
	    limitationsText?: string;
	    conclusionText?: string;
	    includeTimeline?: boolean;
	    includeCleanupLedger?: boolean;
	    // Go type: time
	    updatedAt: any;
	
	    static createFrom(source: any = {}) {
	        return new ReportDraft(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.templateId = source["templateId"];
	        this.title = source["title"];
	        this.clientName = source["clientName"];
	        this.author = source["author"];
	        this.classification = source["classification"];
	        this.assessmentType = source["assessmentType"];
	        this.overallRiskRating = source["overallRiskRating"];
	        this.executiveSummary = source["executiveSummary"];
	        this.businessImpact = source["businessImpact"];
	        this.methodologyText = source["methodologyText"];
	        this.scopeNotes = source["scopeNotes"];
	        this.outOfScopeNotes = source["outOfScopeNotes"];
	        this.attackNarrative = source["attackNarrative"];
	        this.limitationsText = source["limitationsText"];
	        this.conclusionText = source["conclusionText"];
	        this.includeTimeline = source["includeTimeline"];
	        this.includeCleanupLedger = source["includeCleanupLedger"];
	        this.updatedAt = this.convertValues(source["updatedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TopologyNodePosition {
	    x: number;
	    y: number;
	    width?: number;
	    height?: number;
	
	    static createFrom(source: any = {}) {
	        return new TopologyNodePosition(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.x = source["x"];
	        this.y = source["y"];
	        this.width = source["width"];
	        this.height = source["height"];
	    }
	}
	export class TopologyLayout {
	    id: string;
	    engagementId?: string;
	    positions: Record<string, TopologyNodePosition>;
	    updatedAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new TopologyLayout(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.positions = this.convertValues(source["positions"], TopologyNodePosition, true);
	        this.updatedAt = source["updatedAt"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TopologyEdge {
	    id: string;
	    engagementId?: string;
	    sourceId: string;
	    targetId: string;
	    kind: string;
	    label?: string;
	    port?: string;
	    protocol?: string;
	    bidirectional?: boolean;
	    notes?: string;
	    source?: string;
	
	    static createFrom(source: any = {}) {
	        return new TopologyEdge(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.sourceId = source["sourceId"];
	        this.targetId = source["targetId"];
	        this.kind = source["kind"];
	        this.label = source["label"];
	        this.port = source["port"];
	        this.protocol = source["protocol"];
	        this.bidirectional = source["bidirectional"];
	        this.notes = source["notes"];
	        this.source = source["source"];
	    }
	}
	export class TopologyZone {
	    id: string;
	    engagementId?: string;
	    name: string;
	    kind: string;
	    cidr?: string;
	    domain?: string;
	    vlan?: string;
	    color?: string;
	    notes?: string;
	    x: number;
	    y: number;
	    width: number;
	    height: number;
	
	    static createFrom(source: any = {}) {
	        return new TopologyZone(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.cidr = source["cidr"];
	        this.domain = source["domain"];
	        this.vlan = source["vlan"];
	        this.color = source["color"];
	        this.notes = source["notes"];
	        this.x = source["x"];
	        this.y = source["y"];
	        this.width = source["width"];
	        this.height = source["height"];
	    }
	}
	export class ScriptResult {
	    id: string;
	    output: string;
	
	    static createFrom(source: any = {}) {
	        return new ScriptResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.output = source["output"];
	    }
	}
	export class PortFinding {
	    id: string;
	    hostId: string;
	    engagementId?: string;
	    port: number;
	    protocol: string;
	    service: string;
	    product?: string;
	    version?: string;
	    state: string;
	    scriptResults?: ScriptResult[];
	    source: string;
	    // Go type: time
	    createdAt: any;
	
	    static createFrom(source: any = {}) {
	        return new PortFinding(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.hostId = source["hostId"];
	        this.engagementId = source["engagementId"];
	        this.port = source["port"];
	        this.protocol = source["protocol"];
	        this.service = source["service"];
	        this.product = source["product"];
	        this.version = source["version"];
	        this.state = source["state"];
	        this.scriptResults = this.convertValues(source["scriptResults"], ScriptResult);
	        this.source = source["source"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class WebReconWordlistRecord {
	    id: string;
	    engagementId?: string;
	    name: string;
	    category?: string;
	    source?: string;
	    description?: string;
	    words: string[];
	    tags?: string[];
	    updatedAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new WebReconWordlistRecord(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.name = source["name"];
	        this.category = source["category"];
	        this.source = source["source"];
	        this.description = source["description"];
	        this.words = source["words"];
	        this.tags = source["tags"];
	        this.updatedAt = source["updatedAt"];
	    }
	}
	export class SnippetChainStep {
	    id: string;
	    title: string;
	    description?: string;
	    snippetId?: string;
	    command: string;
	    confirmBeforeRun: boolean;
	    delayMs?: number;
	    stopOnError: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SnippetChainStep(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.description = source["description"];
	        this.snippetId = source["snippetId"];
	        this.command = source["command"];
	        this.confirmBeforeRun = source["confirmBeforeRun"];
	        this.delayMs = source["delayMs"];
	        this.stopOnError = source["stopOnError"];
	    }
	}
	export class SnippetChain {
	    id: string;
	    name: string;
	    description?: string;
	    hostId?: string;
	    targetOs?: string;
	    category?: string;
	    steps: SnippetChainStep[];
	    stopOnError: boolean;
	    autoRunWithoutPrompt: boolean;
	    tags?: string[];
	    createdAt?: string;
	    updatedAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new SnippetChain(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.description = source["description"];
	        this.hostId = source["hostId"];
	        this.targetOs = source["targetOs"];
	        this.category = source["category"];
	        this.steps = this.convertValues(source["steps"], SnippetChainStep);
	        this.stopOnError = source["stopOnError"];
	        this.autoRunWithoutPrompt = source["autoRunWithoutPrompt"];
	        this.tags = source["tags"];
	        this.createdAt = source["createdAt"];
	        this.updatedAt = source["updatedAt"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SnippetVariable {
	    name: string;
	    defaultValue?: string;
	    description?: string;
	    secretRef?: string;
	
	    static createFrom(source: any = {}) {
	        return new SnippetVariable(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.defaultValue = source["defaultValue"];
	        this.description = source["description"];
	        this.secretRef = source["secretRef"];
	    }
	}
	export class Snippet {
	    id: string;
	    name: string;
	    description?: string;
	    body: string;
	    variables?: SnippetVariable[];
	    tags?: string[];
	    confirmBeforeRun: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Snippet(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.description = source["description"];
	        this.body = source["body"];
	        this.variables = this.convertValues(source["variables"], SnippetVariable);
	        this.tags = source["tags"];
	        this.confirmBeforeRun = source["confirmBeforeRun"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class NotePage {
	    id: string;
	    hostId?: string;
	    engagementId?: string;
	    parentId?: string;
	    isFolder: boolean;
	    title: string;
	    type: string;
	    body: string;
	    order: number;
	    // Go type: time
	    createdAt: any;
	    // Go type: time
	    updatedAt: any;
	
	    static createFrom(source: any = {}) {
	        return new NotePage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.hostId = source["hostId"];
	        this.engagementId = source["engagementId"];
	        this.parentId = source["parentId"];
	        this.isFolder = source["isFolder"];
	        this.title = source["title"];
	        this.type = source["type"];
	        this.body = source["body"];
	        this.order = source["order"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
	        this.updatedAt = this.convertValues(source["updatedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class FindingItem {
	    id: string;
	    engagementId: string;
	    title: string;
	    category: string;
	    severity: string;
	    status: string;
	    hostId?: string;
	    affectedHosts?: string[];
	    description: string;
	    impact?: string;
	    remediation?: string;
	    remediationVerify?: string;
	    remediationEffort?: string;
	    cve?: string;
	    cwe?: string;
	    cvss?: string;
	    cvssVersion?: string;
	    cvssVector?: string;
	    mitreAttack?: string;
	    references?: string[];
	    order?: number;
	    evidenceIds?: string[];
	    noteIds?: string[];
	    // Go type: time
	    createdAt: any;
	    // Go type: time
	    updatedAt: any;
	    tags?: string[];
	
	    static createFrom(source: any = {}) {
	        return new FindingItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.title = source["title"];
	        this.category = source["category"];
	        this.severity = source["severity"];
	        this.status = source["status"];
	        this.hostId = source["hostId"];
	        this.affectedHosts = source["affectedHosts"];
	        this.description = source["description"];
	        this.impact = source["impact"];
	        this.remediation = source["remediation"];
	        this.remediationVerify = source["remediationVerify"];
	        this.remediationEffort = source["remediationEffort"];
	        this.cve = source["cve"];
	        this.cwe = source["cwe"];
	        this.cvss = source["cvss"];
	        this.cvssVersion = source["cvssVersion"];
	        this.cvssVector = source["cvssVector"];
	        this.mitreAttack = source["mitreAttack"];
	        this.references = source["references"];
	        this.order = source["order"];
	        this.evidenceIds = source["evidenceIds"];
	        this.noteIds = source["noteIds"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
	        this.updatedAt = this.convertValues(source["updatedAt"], null);
	        this.tags = source["tags"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class EvidenceItem {
	    id: string;
	    engagementId: string;
	    findingId?: string;
	    category: string;
	    title: string;
	    type: string;
	    command?: string;
	    contentFormat?: string;
	    codeLanguage?: string;
	    content: string;
	    imageDataBase64?: string;
	    imageMimeType?: string;
	    imageWidth?: number;
	    imageHeight?: number;
	    caption?: string;
	    hostId?: string;
	    severity?: string;
	    // Go type: time
	    capturedAt: any;
	    source?: string;
	    inReport: boolean;
	    pinToTimeline?: boolean;
	    tags?: string[];
	
	    static createFrom(source: any = {}) {
	        return new EvidenceItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.findingId = source["findingId"];
	        this.category = source["category"];
	        this.title = source["title"];
	        this.type = source["type"];
	        this.command = source["command"];
	        this.contentFormat = source["contentFormat"];
	        this.codeLanguage = source["codeLanguage"];
	        this.content = source["content"];
	        this.imageDataBase64 = source["imageDataBase64"];
	        this.imageMimeType = source["imageMimeType"];
	        this.imageWidth = source["imageWidth"];
	        this.imageHeight = source["imageHeight"];
	        this.caption = source["caption"];
	        this.hostId = source["hostId"];
	        this.severity = source["severity"];
	        this.capturedAt = this.convertValues(source["capturedAt"], null);
	        this.source = source["source"];
	        this.inReport = source["inReport"];
	        this.pinToTimeline = source["pinToTimeline"];
	        this.tags = source["tags"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class WinrmProfile {
	    id: string;
	    engagementId?: string;
	    hostId?: string;
	    name: string;
	    host: string;
	    port: number;
	    useTls: boolean;
	    insecureSkipVerify?: boolean;
	    authType: string;
	    domain?: string;
	    username?: string;
	    password?: string;
	    ntHash?: string;
	    identityId?: string;
	    credentialId?: string;
	    socksProxyAddr?: string;
	    timeoutSec?: number;
	    notes?: string;
	    createdAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new WinrmProfile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.hostId = source["hostId"];
	        this.name = source["name"];
	        this.host = source["host"];
	        this.port = source["port"];
	        this.useTls = source["useTls"];
	        this.insecureSkipVerify = source["insecureSkipVerify"];
	        this.authType = source["authType"];
	        this.domain = source["domain"];
	        this.username = source["username"];
	        this.password = source["password"];
	        this.ntHash = source["ntHash"];
	        this.identityId = source["identityId"];
	        this.credentialId = source["credentialId"];
	        this.socksProxyAddr = source["socksProxyAddr"];
	        this.timeoutSec = source["timeoutSec"];
	        this.notes = source["notes"];
	        this.createdAt = source["createdAt"];
	    }
	}
	export class NetworkRoute {
	    id: string;
	    engagementId?: string;
	    name: string;
	    kind: string;
	    tool: string;
	    bindAddress: string;
	    listenPort: number;
	    socksPort?: number;
	    interfaceName?: string;
	    subnets?: string[];
	    hops?: string[];
	    remoteSpecs?: string[];
	    reverse: boolean;
	    selfCert: boolean;
	    ignoreCert: boolean;
	    binaryPath?: string;
	    extraArgs?: string;
	    sshTarget?: string;
	    relayHostId?: string;
	    forwardMode?: string;
	    forwardTarget?: string;
	    status?: string;
	    lastCheck?: string;
	    notes?: string;
	    createdAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new NetworkRoute(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.tool = source["tool"];
	        this.bindAddress = source["bindAddress"];
	        this.listenPort = source["listenPort"];
	        this.socksPort = source["socksPort"];
	        this.interfaceName = source["interfaceName"];
	        this.subnets = source["subnets"];
	        this.hops = source["hops"];
	        this.remoteSpecs = source["remoteSpecs"];
	        this.reverse = source["reverse"];
	        this.selfCert = source["selfCert"];
	        this.ignoreCert = source["ignoreCert"];
	        this.binaryPath = source["binaryPath"];
	        this.extraArgs = source["extraArgs"];
	        this.sshTarget = source["sshTarget"];
	        this.relayHostId = source["relayHostId"];
	        this.forwardMode = source["forwardMode"];
	        this.forwardTarget = source["forwardTarget"];
	        this.status = source["status"];
	        this.lastCheck = source["lastCheck"];
	        this.notes = source["notes"];
	        this.createdAt = source["createdAt"];
	    }
	}
	export class ProxyProfile {
	    id: string;
	    name: string;
	    engagementId?: string;
	    type: string;
	    jumpHostIds?: string[];
	    command?: string;
	    socksAddress?: string;
	    socksUsername?: string;
	    socksPassword?: string;
	
	    static createFrom(source: any = {}) {
	        return new ProxyProfile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.engagementId = source["engagementId"];
	        this.type = source["type"];
	        this.jumpHostIds = source["jumpHostIds"];
	        this.command = source["command"];
	        this.socksAddress = source["socksAddress"];
	        this.socksUsername = source["socksUsername"];
	        this.socksPassword = source["socksPassword"];
	    }
	}
	export class ForwardRule {
	    id: string;
	    hostId?: string;
	    engagementId?: string;
	    type: string;
	    bindAddress: string;
	    bindPort: number;
	    targetHost?: string;
	    targetPort?: number;
	    autoStart: boolean;
	    label?: string;
	
	    static createFrom(source: any = {}) {
	        return new ForwardRule(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.hostId = source["hostId"];
	        this.engagementId = source["engagementId"];
	        this.type = source["type"];
	        this.bindAddress = source["bindAddress"];
	        this.bindPort = source["bindPort"];
	        this.targetHost = source["targetHost"];
	        this.targetPort = source["targetPort"];
	        this.autoStart = source["autoStart"];
	        this.label = source["label"];
	    }
	}
	export class HostRecord {
	    id: string;
	    label: string;
	    address: string;
	    port: number;
	    groupId?: string;
	    identityId?: string;
	    initialDir?: string;
	    tags?: string[];
	    color?: string;
	    favorite?: boolean;
	    jumpChain?: string[];
	    forwardRuleIds?: string[];
	    proxyProfileId?: string;
	    proxyCommand?: string;
	    sessionLogging?: boolean;
	    engagementId?: string;
	    fqdn?: string;
	    domain?: string;
	    secondaryIps?: string[];
	    os?: string;
	    role?: string;
	    roles?: string[];
	    compromiseStatus?: string;
	    zoneId?: string;
	    summaryNote?: string;
	    assetOnly?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new HostRecord(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.address = source["address"];
	        this.port = source["port"];
	        this.groupId = source["groupId"];
	        this.identityId = source["identityId"];
	        this.initialDir = source["initialDir"];
	        this.tags = source["tags"];
	        this.color = source["color"];
	        this.favorite = source["favorite"];
	        this.jumpChain = source["jumpChain"];
	        this.forwardRuleIds = source["forwardRuleIds"];
	        this.proxyProfileId = source["proxyProfileId"];
	        this.proxyCommand = source["proxyCommand"];
	        this.sessionLogging = source["sessionLogging"];
	        this.engagementId = source["engagementId"];
	        this.fqdn = source["fqdn"];
	        this.domain = source["domain"];
	        this.secondaryIps = source["secondaryIps"];
	        this.os = source["os"];
	        this.role = source["role"];
	        this.roles = source["roles"];
	        this.compromiseStatus = source["compromiseStatus"];
	        this.zoneId = source["zoneId"];
	        this.summaryNote = source["summaryNote"];
	        this.assetOnly = source["assetOnly"];
	    }
	}
	export class EngagementPackage {
	    version: number;
	    encrypted: boolean;
	    salt?: string;
	    nonce?: string;
	    ciphertext?: string;
	    engagement: Engagement;
	    hosts?: HostRecord[];
	    forwardRules?: ForwardRule[];
	    proxyProfiles?: ProxyProfile[];
	    networkRoutes?: NetworkRoute[];
	    winrmProfiles?: WinrmProfile[];
	    apiRequests?: ApiRequestItem[];
	    apiEnvironments?: ApiEnvironment[];
	    credentials?: CredentialEntry[];
	    evidence?: EvidenceItem[];
	    findings?: FindingItem[];
	    notes?: NotePage[];
	    snippets?: Snippet[];
	    snippetChains?: SnippetChain[];
	    wordlists?: string[];
	    customWordlists?: WebReconWordlistRecord[];
	    portFindings?: PortFinding[];
	    topologyZones?: TopologyZone[];
	    topologyEdges?: TopologyEdge[];
	    topologyLayouts?: TopologyLayout[];
	    reportDrafts?: ReportDraft[];
	    timelineEntries?: TimelineEntry[];
	    cleanupItems?: CleanupItem[];
	
	    static createFrom(source: any = {}) {
	        return new EngagementPackage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.version = source["version"];
	        this.encrypted = source["encrypted"];
	        this.salt = source["salt"];
	        this.nonce = source["nonce"];
	        this.ciphertext = source["ciphertext"];
	        this.engagement = this.convertValues(source["engagement"], Engagement);
	        this.hosts = this.convertValues(source["hosts"], HostRecord);
	        this.forwardRules = this.convertValues(source["forwardRules"], ForwardRule);
	        this.proxyProfiles = this.convertValues(source["proxyProfiles"], ProxyProfile);
	        this.networkRoutes = this.convertValues(source["networkRoutes"], NetworkRoute);
	        this.winrmProfiles = this.convertValues(source["winrmProfiles"], WinrmProfile);
	        this.apiRequests = this.convertValues(source["apiRequests"], ApiRequestItem);
	        this.apiEnvironments = this.convertValues(source["apiEnvironments"], ApiEnvironment);
	        this.credentials = this.convertValues(source["credentials"], CredentialEntry);
	        this.evidence = this.convertValues(source["evidence"], EvidenceItem);
	        this.findings = this.convertValues(source["findings"], FindingItem);
	        this.notes = this.convertValues(source["notes"], NotePage);
	        this.snippets = this.convertValues(source["snippets"], Snippet);
	        this.snippetChains = this.convertValues(source["snippetChains"], SnippetChain);
	        this.wordlists = source["wordlists"];
	        this.customWordlists = this.convertValues(source["customWordlists"], WebReconWordlistRecord);
	        this.portFindings = this.convertValues(source["portFindings"], PortFinding);
	        this.topologyZones = this.convertValues(source["topologyZones"], TopologyZone);
	        this.topologyEdges = this.convertValues(source["topologyEdges"], TopologyEdge);
	        this.topologyLayouts = this.convertValues(source["topologyLayouts"], TopologyLayout);
	        this.reportDrafts = this.convertValues(source["reportDrafts"], ReportDraft);
	        this.timelineEntries = this.convertValues(source["timelineEntries"], TimelineEntry);
	        this.cleanupItems = this.convertValues(source["cleanupItems"], CleanupItem);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ExternalManagedFileInfo {
	    id: string;
	    name: string;
	    kind: string;
	    description: string;
	    featureLabel: string;
	    filePath: string;
	    defaultName: string;
	    exists: boolean;
	    itemCount: number;
	    sizeBytes: number;
	    lastModified?: string;
	
	    static createFrom(source: any = {}) {
	        return new ExternalManagedFileInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.description = source["description"];
	        this.featureLabel = source["featureLabel"];
	        this.filePath = source["filePath"];
	        this.defaultName = source["defaultName"];
	        this.exists = source["exists"];
	        this.itemCount = source["itemCount"];
	        this.sizeBytes = source["sizeBytes"];
	        this.lastModified = source["lastModified"];
	    }
	}
	export class FileItem {
	    name: string;
	    path: string;
	    size: number;
	    isDir: boolean;
	    modTime: number;
	    permissions: string;
	
	    static createFrom(source: any = {}) {
	        return new FileItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.path = source["path"];
	        this.size = source["size"];
	        this.isDir = source["isDir"];
	        this.modTime = source["modTime"];
	        this.permissions = source["permissions"];
	    }
	}
	export class FileTransferCommandOptions {
	    filename: string;
	    localIp: string;
	    port: number;
	    useTLS: boolean;
	    targetOs: string;
	    targetDestDir?: string;
	    shareName?: string;
	    sha256?: string;
	    md5?: string;
	    enableUpload: boolean;
	    uploadFilePath?: string;
	    basicAuthUser?: string;
	
	    static createFrom(source: any = {}) {
	        return new FileTransferCommandOptions(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.filename = source["filename"];
	        this.localIp = source["localIp"];
	        this.port = source["port"];
	        this.useTLS = source["useTLS"];
	        this.targetOs = source["targetOs"];
	        this.targetDestDir = source["targetDestDir"];
	        this.shareName = source["shareName"];
	        this.sha256 = source["sha256"];
	        this.md5 = source["md5"];
	        this.enableUpload = source["enableUpload"];
	        this.uploadFilePath = source["uploadFilePath"];
	        this.basicAuthUser = source["basicAuthUser"];
	    }
	}
	export class TargetTransferMethod {
	    id: string;
	    tool: string;
	    title: string;
	    targetOs: string;
	    category: string;
	    command: string;
	    notes?: string;
	
	    static createFrom(source: any = {}) {
	        return new TargetTransferMethod(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.tool = source["tool"];
	        this.title = source["title"];
	        this.targetOs = source["targetOs"];
	        this.category = source["category"];
	        this.command = source["command"];
	        this.notes = source["notes"];
	    }
	}
	export class FileTransferCommandSet {
	    filename: string;
	    url: string;
	    localIp: string;
	    port: number;
	    sha256?: string;
	    md5?: string;
	    methods: TargetTransferMethod[];
	    opsecWarnings?: string[];
	
	    static createFrom(source: any = {}) {
	        return new FileTransferCommandSet(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.filename = source["filename"];
	        this.url = source["url"];
	        this.localIp = source["localIp"];
	        this.port = source["port"];
	        this.sha256 = source["sha256"];
	        this.md5 = source["md5"];
	        this.methods = this.convertValues(source["methods"], TargetTransferMethod);
	        this.opsecWarnings = source["opsecWarnings"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class FileTransferEvent {
	    timestamp: string;
	    method: string;
	    path: string;
	    remoteAddr: string;
	    status: number;
	    bytes: number;
	    note?: string;
	
	    static createFrom(source: any = {}) {
	        return new FileTransferEvent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.timestamp = source["timestamp"];
	        this.method = source["method"];
	        this.path = source["path"];
	        this.remoteAddr = source["remoteAddr"];
	        this.status = source["status"];
	        this.bytes = source["bytes"];
	        this.note = source["note"];
	    }
	}
	export class FileTransferServerConfig {
	    id: string;
	    name: string;
	    kind: string;
	    directory: string;
	    bindAddress: string;
	    port: number;
	    enableUpload: boolean;
	    useTLS: boolean;
	    shareName?: string;
	    basicAuthUser?: string;
	    basicAuthPassword?: string;
	
	    static createFrom(source: any = {}) {
	        return new FileTransferServerConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.directory = source["directory"];
	        this.bindAddress = source["bindAddress"];
	        this.port = source["port"];
	        this.enableUpload = source["enableUpload"];
	        this.useTLS = source["useTLS"];
	        this.shareName = source["shareName"];
	        this.basicAuthUser = source["basicAuthUser"];
	        this.basicAuthPassword = source["basicAuthPassword"];
	    }
	}
	export class FileTransferServerInfo {
	    id: string;
	    name: string;
	    kind: string;
	    directory: string;
	    bindAddress: string;
	    port: number;
	    enableUpload: boolean;
	    useTLS: boolean;
	    shareName?: string;
	    hasBasicAuth: boolean;
	    status: string;
	    startedAt?: string;
	    servedCount: number;
	    uploadCount: number;
	    commandPreview: string;
	    opsecWarnings?: string[];
	    recentEvents?: FileTransferEvent[];
	    errorMsg?: string;
	
	    static createFrom(source: any = {}) {
	        return new FileTransferServerInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.directory = source["directory"];
	        this.bindAddress = source["bindAddress"];
	        this.port = source["port"];
	        this.enableUpload = source["enableUpload"];
	        this.useTLS = source["useTLS"];
	        this.shareName = source["shareName"];
	        this.hasBasicAuth = source["hasBasicAuth"];
	        this.status = source["status"];
	        this.startedAt = source["startedAt"];
	        this.servedCount = source["servedCount"];
	        this.uploadCount = source["uploadCount"];
	        this.commandPreview = source["commandPreview"];
	        this.opsecWarnings = source["opsecWarnings"];
	        this.recentEvents = this.convertValues(source["recentEvents"], FileTransferEvent);
	        this.errorMsg = source["errorMsg"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class FirmwareImageInfo {
	    id: string;
	    name: string;
	    boardId: string;
	    format: string;
	    filePath: string;
	    sizeBytes: number;
	    exists: boolean;
	    version?: string;
	    description?: string;
	    offsetHex?: string;
	
	    static createFrom(source: any = {}) {
	        return new FirmwareImageInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.boardId = source["boardId"];
	        this.format = source["format"];
	        this.filePath = source["filePath"];
	        this.sizeBytes = source["sizeBytes"];
	        this.exists = source["exists"];
	        this.version = source["version"];
	        this.description = source["description"];
	        this.offsetHex = source["offsetHex"];
	    }
	}
	export class FlashRequest {
	    boardId: string;
	    method: string;
	    portOrMount: string;
	    firmwarePath: string;
	    baudRate?: number;
	    offset?: number;
	    useEsptoolFallback?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new FlashRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.boardId = source["boardId"];
	        this.method = source["method"];
	        this.portOrMount = source["portOrMount"];
	        this.firmwarePath = source["firmwarePath"];
	        this.baudRate = source["baudRate"];
	        this.offset = source["offset"];
	        this.useEsptoolFallback = source["useEsptoolFallback"];
	    }
	}
	export class FlashTargetInfo {
	    boardId: string;
	    method: string;
	    portOrMount: string;
	    label: string;
	    ready: boolean;
	    hint?: string;
	
	    static createFrom(source: any = {}) {
	        return new FlashTargetInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.boardId = source["boardId"];
	        this.method = source["method"];
	        this.portOrMount = source["portOrMount"];
	        this.label = source["label"];
	        this.ready = source["ready"];
	        this.hint = source["hint"];
	    }
	}
	export class ForgeProtocolRequest {
	    protocol: string;
	    addressHex: string;
	    commandHex: string;
	    codeHex: string;
	    frequencyMHz: number;
	    teUs: number;
	    toggleBit: boolean;
	    name: string;
	
	    static createFrom(source: any = {}) {
	        return new ForgeProtocolRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.protocol = source["protocol"];
	        this.addressHex = source["addressHex"];
	        this.commandHex = source["commandHex"];
	        this.codeHex = source["codeHex"];
	        this.frequencyMHz = source["frequencyMHz"];
	        this.teUs = source["teUs"];
	        this.toggleBit = source["toggleBit"];
	        this.name = source["name"];
	    }
	}
	
	export class ForwardTunnelStatus {
	    id: string;
	    ruleId: string;
	    sessionId: string;
	    hostId?: string;
	    type: string;
	    bindAddress: string;
	    bindPort: number;
	    targetHost?: string;
	    targetPort?: number;
	    status: string;
	    bytesIn: number;
	    bytesOut: number;
	    activeConns: number;
	    errorMessage?: string;
	
	    static createFrom(source: any = {}) {
	        return new ForwardTunnelStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.ruleId = source["ruleId"];
	        this.sessionId = source["sessionId"];
	        this.hostId = source["hostId"];
	        this.type = source["type"];
	        this.bindAddress = source["bindAddress"];
	        this.bindPort = source["bindPort"];
	        this.targetHost = source["targetHost"];
	        this.targetPort = source["targetPort"];
	        this.status = source["status"];
	        this.bytesIn = source["bytesIn"];
	        this.bytesOut = source["bytesOut"];
	        this.activeConns = source["activeConns"];
	        this.errorMessage = source["errorMessage"];
	    }
	}
	export class PivotInstanceInfo {
	    id: string;
	    routeId?: string;
	    engagementId?: string;
	    name: string;
	    tool: string;
	    bindAddress: string;
	    listenPort: number;
	    socksPort?: number;
	    interfaceName?: string;
	    subnets?: string[];
	    status: string;
	    pid?: number;
	    binaryPath?: string;
	    startedAt?: string;
	    stoppedAt?: string;
	    errorMsg?: string;
	    commandPreview: string;
	    opsecWarnings?: string[];
	    recentLogs?: string[];
	    connectedAgents?: string[];
	
	    static createFrom(source: any = {}) {
	        return new PivotInstanceInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.routeId = source["routeId"];
	        this.engagementId = source["engagementId"];
	        this.name = source["name"];
	        this.tool = source["tool"];
	        this.bindAddress = source["bindAddress"];
	        this.listenPort = source["listenPort"];
	        this.socksPort = source["socksPort"];
	        this.interfaceName = source["interfaceName"];
	        this.subnets = source["subnets"];
	        this.status = source["status"];
	        this.pid = source["pid"];
	        this.binaryPath = source["binaryPath"];
	        this.startedAt = source["startedAt"];
	        this.stoppedAt = source["stoppedAt"];
	        this.errorMsg = source["errorMsg"];
	        this.commandPreview = source["commandPreview"];
	        this.opsecWarnings = source["opsecWarnings"];
	        this.recentLogs = source["recentLogs"];
	        this.connectedAgents = source["connectedAgents"];
	    }
	}
	export class RawTcpSessionStats {
	    id: string;
	    remoteAddr: string;
	    localAddr: string;
	    isListener: boolean;
	    listenerPort?: number;
	    bytesSent: number;
	    bytesReceived: number;
	    // Go type: time
	    connectedAt: any;
	    lineMode: boolean;
	    lineEnding: string;
	
	    static createFrom(source: any = {}) {
	        return new RawTcpSessionStats(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.remoteAddr = source["remoteAddr"];
	        this.localAddr = source["localAddr"];
	        this.isListener = source["isListener"];
	        this.listenerPort = source["listenerPort"];
	        this.bytesSent = source["bytesSent"];
	        this.bytesReceived = source["bytesReceived"];
	        this.connectedAt = this.convertValues(source["connectedAt"], null);
	        this.lineMode = source["lineMode"];
	        this.lineEnding = source["lineEnding"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ManagedListenerInfo {
	    id: string;
	    profileId?: string;
	    name: string;
	    kind: string;
	    tool: string;
	    bindAddress: string;
	    bindPort: number;
	    status: string;
	    errorMsg?: string;
	    startedAt?: string;
	    catchCount: number;
	    activeSessions?: RawTcpSessionStats[];
	    sessionId?: string;
	    commandPreview?: string;
	    opsecWarnings?: string[];
	
	    static createFrom(source: any = {}) {
	        return new ManagedListenerInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.profileId = source["profileId"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.tool = source["tool"];
	        this.bindAddress = source["bindAddress"];
	        this.bindPort = source["bindPort"];
	        this.status = source["status"];
	        this.errorMsg = source["errorMsg"];
	        this.startedAt = source["startedAt"];
	        this.catchCount = source["catchCount"];
	        this.activeSessions = this.convertValues(source["activeSessions"], RawTcpSessionStats);
	        this.sessionId = source["sessionId"];
	        this.commandPreview = source["commandPreview"];
	        this.opsecWarnings = source["opsecWarnings"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class OpsHostSnapshot {
	    origin: string;
	    sessionId?: string;
	    label: string;
	    hostname?: string;
	    ip?: string;
	    active: boolean;
	    listeners: ManagedListenerInfo[];
	    fileServers: FileTransferServerInfo[];
	    pivots: PivotInstanceInfo[];
	
	    static createFrom(source: any = {}) {
	        return new OpsHostSnapshot(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.origin = source["origin"];
	        this.sessionId = source["sessionId"];
	        this.label = source["label"];
	        this.hostname = source["hostname"];
	        this.ip = source["ip"];
	        this.active = source["active"];
	        this.listeners = this.convertValues(source["listeners"], ManagedListenerInfo);
	        this.fileServers = this.convertValues(source["fileServers"], FileTransferServerInfo);
	        this.pivots = this.convertValues(source["pivots"], PivotInstanceInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class GlobalOpsOverview {
	    activeMode: string;
	    activeSessionId?: string;
	    local: OpsHostSnapshot;
	    agents: OpsHostSnapshot[];
	
	    static createFrom(source: any = {}) {
	        return new GlobalOpsOverview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.activeMode = source["activeMode"];
	        this.activeSessionId = source["activeSessionId"];
	        this.local = this.convertValues(source["local"], OpsHostSnapshot);
	        this.agents = this.convertValues(source["agents"], OpsHostSnapshot);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class GpioPinState {
	    pin: number;
	    mode: string;
	    value: number;
	
	    static createFrom(source: any = {}) {
	        return new GpioPinState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.pin = source["pin"];
	        this.mode = source["mode"];
	        this.value = source["value"];
	    }
	}
	export class GroupDefaults {
	    port?: number;
	    username?: string;
	    identityId?: string;
	    initialDir?: string;
	    keepaliveSecs?: number;
	    proxyProfileId?: string;
	    sessionLogging?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new GroupDefaults(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.port = source["port"];
	        this.username = source["username"];
	        this.identityId = source["identityId"];
	        this.initialDir = source["initialDir"];
	        this.keepaliveSecs = source["keepaliveSecs"];
	        this.proxyProfileId = source["proxyProfileId"];
	        this.sessionLogging = source["sessionLogging"];
	    }
	}
	export class GroupRecord {
	    id: string;
	    name: string;
	    parentId?: string;
	    defaultSettings: GroupDefaults;
	
	    static createFrom(source: any = {}) {
	        return new GroupRecord(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.parentId = source["parentId"];
	        this.defaultSettings = this.convertValues(source["defaultSettings"], GroupDefaults);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HexExecChunk {
	    payloadExpr: string;
	    delayMs?: number;
	
	    static createFrom(source: any = {}) {
	        return new HexExecChunk(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.payloadExpr = source["payloadExpr"];
	        this.delayMs = source["delayMs"];
	    }
	}
	export class HexParsePreview {
	    byteCount: number;
	    hexCompact: string;
	    hexDump: string;
	    base64: string;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new HexParsePreview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.byteCount = source["byteCount"];
	        this.hexCompact = source["hexCompact"];
	        this.hexDump = source["hexDump"];
	        this.base64 = source["base64"];
	        this.error = source["error"];
	    }
	}
	export class HexRunRequest {
	    executionId?: string;
	    targetType: string;
	    sessionId?: string;
	    executable: string;
	    args?: string[];
	    workingDir?: string;
	    chunks: HexExecChunk[];
	    timeoutSec?: number;
	    envVars?: ApiKeyValue[];
	
	    static createFrom(source: any = {}) {
	        return new HexRunRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.executionId = source["executionId"];
	        this.targetType = source["targetType"];
	        this.sessionId = source["sessionId"];
	        this.executable = source["executable"];
	        this.args = source["args"];
	        this.workingDir = source["workingDir"];
	        this.chunks = this.convertValues(source["chunks"], HexExecChunk);
	        this.timeoutSec = source["timeoutSec"];
	        this.envVars = this.convertValues(source["envVars"], ApiKeyValue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HexRunResult {
	    executionId?: string;
	    targetType: string;
	    inputByteCount: number;
	    inputHexPreview?: string;
	    exitCode: number;
	    durationMs: number;
	    stdoutHexDump: string;
	    stdoutAscii: string;
	    stdoutBase64: string;
	    stdoutBytes: number;
	    stderrHexDump: string;
	    stderrAscii: string;
	    stderrBytes: number;
	    truncated?: boolean;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new HexRunResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.executionId = source["executionId"];
	        this.targetType = source["targetType"];
	        this.inputByteCount = source["inputByteCount"];
	        this.inputHexPreview = source["inputHexPreview"];
	        this.exitCode = source["exitCode"];
	        this.durationMs = source["durationMs"];
	        this.stdoutHexDump = source["stdoutHexDump"];
	        this.stdoutAscii = source["stdoutAscii"];
	        this.stdoutBase64 = source["stdoutBase64"];
	        this.stdoutBytes = source["stdoutBytes"];
	        this.stderrHexDump = source["stderrHexDump"];
	        this.stderrAscii = source["stderrAscii"];
	        this.stderrBytes = source["stderrBytes"];
	        this.truncated = source["truncated"];
	        this.error = source["error"];
	    }
	}
	export class HidMacroRequest {
	    name: string;
	    script: string;
	    keyDelayMs?: number;
	    confirmArmed: boolean;
	
	    static createFrom(source: any = {}) {
	        return new HidMacroRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.script = source["script"];
	        this.keyDelayMs = source["keyDelayMs"];
	        this.confirmArmed = source["confirmArmed"];
	    }
	}
	
	
	
	export class HostedFileEntry {
	    name: string;
	    relPath: string;
	    fullPath: string;
	    size: number;
	    isDir: boolean;
	    modTime: string;
	    sha256?: string;
	    md5?: string;
	
	    static createFrom(source: any = {}) {
	        return new HostedFileEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.relPath = source["relPath"];
	        this.fullPath = source["fullPath"];
	        this.size = source["size"];
	        this.isDir = source["isDir"];
	        this.modTime = source["modTime"];
	        this.sha256 = source["sha256"];
	        this.md5 = source["md5"];
	    }
	}
	export class IdentityRecord {
	    id: string;
	    label: string;
	    username: string;
	    authMethod: string;
	    password?: string;
	    keyId?: string;
	    totpId?: string;
	
	    static createFrom(source: any = {}) {
	        return new IdentityRecord(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.username = source["username"];
	        this.authMethod = source["authMethod"];
	        this.password = source["password"];
	        this.keyId = source["keyId"];
	        this.totpId = source["totpId"];
	    }
	}
	export class IdentitySummary {
	    id: string;
	    label: string;
	    username: string;
	    authMethod: string;
	    keyId?: string;
	    totpId?: string;
	
	    static createFrom(source: any = {}) {
	        return new IdentitySummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.username = source["username"];
	        this.authMethod = source["authMethod"];
	        this.keyId = source["keyId"];
	        this.totpId = source["totpId"];
	    }
	}
	export class ImportedForwardRule {
	    type: string;
	    bindPort: number;
	    targetHost: string;
	    targetPort: number;
	
	    static createFrom(source: any = {}) {
	        return new ImportedForwardRule(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.type = source["type"];
	        this.bindPort = source["bindPort"];
	        this.targetHost = source["targetHost"];
	        this.targetPort = source["targetPort"];
	    }
	}
	export class ImportedHostEntry {
	    label: string;
	    address: string;
	    port: number;
	    username: string;
	    group?: string;
	    tags?: string[];
	    keyPath?: string;
	    password?: string;
	    proxyCommand?: string;
	    forwardRules?: ImportedForwardRule[];
	    alreadyExist?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ImportedHostEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.label = source["label"];
	        this.address = source["address"];
	        this.port = source["port"];
	        this.username = source["username"];
	        this.group = source["group"];
	        this.tags = source["tags"];
	        this.keyPath = source["keyPath"];
	        this.password = source["password"];
	        this.proxyCommand = source["proxyCommand"];
	        this.forwardRules = this.convertValues(source["forwardRules"], ImportedForwardRule);
	        this.alreadyExist = source["alreadyExist"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ImportExecuteOptions {
	    selectedHosts: ImportedHostEntry[];
	    defaultGroup?: string;
	    importKeys: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ImportExecuteOptions(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.selectedHosts = this.convertValues(source["selectedHosts"], ImportedHostEntry);
	        this.defaultGroup = source["defaultGroup"];
	        this.importKeys = source["importKeys"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ImportExecuteResult {
	    hostsImported: number;
	    groupsCreated: number;
	    keysImported: number;
	    tunnelsConfigured: number;
	    warnings: string[];
	
	    static createFrom(source: any = {}) {
	        return new ImportExecuteResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hostsImported = source["hostsImported"];
	        this.groupsCreated = source["groupsCreated"];
	        this.keysImported = source["keysImported"];
	        this.tunnelsConfigured = source["tunnelsConfigured"];
	        this.warnings = source["warnings"];
	    }
	}
	export class ImportScanResult {
	    sourceType: string;
	    hosts: ImportedHostEntry[];
	    groups: string[];
	    totalFound: number;
	    warnings: string[];
	
	    static createFrom(source: any = {}) {
	        return new ImportScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sourceType = source["sourceType"];
	        this.hosts = this.convertValues(source["hosts"], ImportedHostEntry);
	        this.groups = source["groups"];
	        this.totalFound = source["totalFound"];
	        this.warnings = source["warnings"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class LigoloListenerSpec {
	    network: string;
	    listenAddr: string;
	    targetAddr: string;
	
	    static createFrom(source: any = {}) {
	        return new LigoloListenerSpec(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.network = source["network"];
	        this.listenAddr = source["listenAddr"];
	        this.targetAddr = source["targetAddr"];
	    }
	}
	export class ListenerProfile {
	    id: string;
	    name: string;
	    kind: string;
	    tool: string;
	    bindAddress: string;
	    bindPort: number;
	    autoSpawnTab: boolean;
	    options?: Record<string, string>;
	    notes?: string;
	    createdAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new ListenerProfile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.tool = source["tool"];
	        this.bindAddress = source["bindAddress"];
	        this.bindPort = source["bindPort"];
	        this.autoSpawnTab = source["autoSpawnTab"];
	        this.options = source["options"];
	        this.notes = source["notes"];
	        this.createdAt = source["createdAt"];
	    }
	}
	export class LoRaAirtimeResult {
	    symbolMs: number;
	    preambleMs: number;
	    payloadMs: number;
	    totalMs: number;
	    estBitrateBps: number;
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new LoRaAirtimeResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.symbolMs = source["symbolMs"];
	        this.preambleMs = source["preambleMs"];
	        this.payloadMs = source["payloadMs"];
	        this.totalMs = source["totalMs"];
	        this.estBitrateBps = source["estBitrateBps"];
	        this.summary = source["summary"];
	    }
	}
	export class LoRaConfig {
	    frequencyMHz: number;
	    spreadingFactor: number;
	    bandwidthKHz: number;
	    codingRate: number;
	    syncWordHex: string;
	    txPowerDbm: number;
	
	    static createFrom(source: any = {}) {
	        return new LoRaConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.frequencyMHz = source["frequencyMHz"];
	        this.spreadingFactor = source["spreadingFactor"];
	        this.bandwidthKHz = source["bandwidthKHz"];
	        this.codingRate = source["codingRate"];
	        this.syncWordHex = source["syncWordHex"];
	        this.txPowerDbm = source["txPowerDbm"];
	    }
	}
	export class LoRaPacket {
	    receivedAt: string;
	    frequencyMHz: number;
	    rssi: number;
	    snr: number;
	    protocol: string;
	    mtype: string;
	    devAddr?: string;
	    fcnt?: number;
	    fport?: number;
	    adr?: boolean;
	    ack?: boolean;
	    mic?: string;
	    payloadHex: string;
	    payloadAscii?: string;
	    rawHex: string;
	    securityNote?: string;
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new LoRaPacket(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.receivedAt = source["receivedAt"];
	        this.frequencyMHz = source["frequencyMHz"];
	        this.rssi = source["rssi"];
	        this.snr = source["snr"];
	        this.protocol = source["protocol"];
	        this.mtype = source["mtype"];
	        this.devAddr = source["devAddr"];
	        this.fcnt = source["fcnt"];
	        this.fport = source["fport"];
	        this.adr = source["adr"];
	        this.ack = source["ack"];
	        this.mic = source["mic"];
	        this.payloadHex = source["payloadHex"];
	        this.payloadAscii = source["payloadAscii"];
	        this.rawHex = source["rawHex"];
	        this.securityNote = source["securityNote"];
	        this.summary = source["summary"];
	    }
	}
	export class LoRaTxRequest {
	    config: LoRaConfig;
	    payloadHex?: string;
	    payloadText?: string;
	
	    static createFrom(source: any = {}) {
	        return new LoRaTxRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.config = this.convertValues(source["config"], LoRaConfig);
	        this.payloadHex = source["payloadHex"];
	        this.payloadText = source["payloadText"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class LocalSshKeyFile {
	    name: string;
	    path: string;
	    format: string;
	    encrypted: boolean;
	
	    static createFrom(source: any = {}) {
	        return new LocalSshKeyFile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.path = source["path"];
	        this.format = source["format"];
	        this.encrypted = source["encrypted"];
	    }
	}
	
	export class LogicCaptureRequest {
	    channels: number;
	    sampleRateHz: number;
	    sampleCount: number;
	    triggerChannel: number;
	    triggerEdge: string;
	
	    static createFrom(source: any = {}) {
	        return new LogicCaptureRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.channels = source["channels"];
	        this.sampleRateHz = source["sampleRateHz"];
	        this.sampleCount = source["sampleCount"];
	        this.triggerChannel = source["triggerChannel"];
	        this.triggerEdge = source["triggerEdge"];
	    }
	}
	export class LogicCaptureResult {
	    id: string;
	    capturedAt: string;
	    boardId?: string;
	    sampleRateHz: number;
	    channelCount: number;
	    channelNames?: string[];
	    triggerIndex: number;
	    durationUs: number;
	    samples: number[];
	    decodedFrames?: DecodedBusFrame[];
	
	    static createFrom(source: any = {}) {
	        return new LogicCaptureResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.capturedAt = source["capturedAt"];
	        this.boardId = source["boardId"];
	        this.sampleRateHz = source["sampleRateHz"];
	        this.channelCount = source["channelCount"];
	        this.channelNames = source["channelNames"];
	        this.triggerIndex = source["triggerIndex"];
	        this.durationUs = source["durationUs"];
	        this.samples = source["samples"];
	        this.decodedFrames = this.convertValues(source["decodedFrames"], DecodedBusFrame);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class LogicChannelFingerprint {
	    channel: number;
	    name: string;
	    active: boolean;
	    transitions: number;
	    dutyPercent: number;
	    minPulseUs: number;
	    maxPulseUs: number;
	    estFreqHz: number;
	    likelyType: string;
	    hint: string;
	
	    static createFrom(source: any = {}) {
	        return new LogicChannelFingerprint(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.channel = source["channel"];
	        this.name = source["name"];
	        this.active = source["active"];
	        this.transitions = source["transitions"];
	        this.dutyPercent = source["dutyPercent"];
	        this.minPulseUs = source["minPulseUs"];
	        this.maxPulseUs = source["maxPulseUs"];
	        this.estFreqHz = source["estFreqHz"];
	        this.likelyType = source["likelyType"];
	        this.hint = source["hint"];
	    }
	}
	
	export class MifareBlock0Result {
	    uidHex: string;
	    bccHex: string;
	    sakHex: string;
	    atqaHex: string;
	    block0Hex: string;
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new MifareBlock0Result(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.uidHex = source["uidHex"];
	        this.bccHex = source["bccHex"];
	        this.sakHex = source["sakHex"];
	        this.atqaHex = source["atqaHex"];
	        this.block0Hex = source["block0Hex"];
	        this.summary = source["summary"];
	    }
	}
	export class MifareSectorDump {
	    sector: number;
	    keyA?: string;
	    keyB?: string;
	    access?: string;
	    blocks: string[];
	    locked?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new MifareSectorDump(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sector = source["sector"];
	        this.keyA = source["keyA"];
	        this.keyB = source["keyB"];
	        this.access = source["access"];
	        this.blocks = source["blocks"];
	        this.locked = source["locked"];
	    }
	}
	export class MifareDumpResult {
	    uid: string;
	    atqa: string;
	    sak: string;
	    cardType: string;
	    totalSectors: number;
	    unlockedSectors: number;
	    keysTested: number;
	    sectors: MifareSectorDump[];
	    mfdHex: string;
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new MifareDumpResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.uid = source["uid"];
	        this.atqa = source["atqa"];
	        this.sak = source["sak"];
	        this.cardType = source["cardType"];
	        this.totalSectors = source["totalSectors"];
	        this.unlockedSectors = source["unlockedSectors"];
	        this.keysTested = source["keysTested"];
	        this.sectors = this.convertValues(source["sectors"], MifareSectorDump);
	        this.mfdHex = source["mfdHex"];
	        this.summary = source["summary"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class MifareWriteMagicRequest {
	    magicType: string;
	    block0Hex: string;
	    sectorBlocks?: string[];
	    confirmWrite: boolean;
	
	    static createFrom(source: any = {}) {
	        return new MifareWriteMagicRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.magicType = source["magicType"];
	        this.block0Hex = source["block0Hex"];
	        this.sectorBlocks = source["sectorBlocks"];
	        this.confirmWrite = source["confirmWrite"];
	    }
	}
	export class SignalBitRange {
	    startBit: number;
	    endBit: number;
	    length: number;
	    changed: boolean;
	    bitsA: string;
	    bitsB?: string;
	    hexA?: string;
	    hexB?: string;
	    hint: string;
	
	    static createFrom(source: any = {}) {
	        return new SignalBitRange(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.startBit = source["startBit"];
	        this.endBit = source["endBit"];
	        this.length = source["length"];
	        this.changed = source["changed"];
	        this.bitsA = source["bitsA"];
	        this.bitsB = source["bitsB"];
	        this.hexA = source["hexA"];
	        this.hexB = source["hexB"];
	        this.hint = source["hint"];
	    }
	}
	export class MultiSignalBitRow {
	    captureId: string;
	    name: string;
	    protocol: string;
	    bitCount: number;
	    bits: string;
	    hexBytes: string;
	
	    static createFrom(source: any = {}) {
	        return new MultiSignalBitRow(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.captureId = source["captureId"];
	        this.name = source["name"];
	        this.protocol = source["protocol"];
	        this.bitCount = source["bitCount"];
	        this.bits = source["bits"];
	        this.hexBytes = source["hexBytes"];
	    }
	}
	export class MultiSignalBitMatrix {
	    bitCount: number;
	    changedColumns: string;
	    staticCount: number;
	    dynamicCount: number;
	    staticMaskHex: string;
	    dynamicMaskHex: string;
	    rollingVerdict?: string;
	    rollingNote?: string;
	    rows: MultiSignalBitRow[];
	    ranges: SignalBitRange[];
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new MultiSignalBitMatrix(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.bitCount = source["bitCount"];
	        this.changedColumns = source["changedColumns"];
	        this.staticCount = source["staticCount"];
	        this.dynamicCount = source["dynamicCount"];
	        this.staticMaskHex = source["staticMaskHex"];
	        this.dynamicMaskHex = source["dynamicMaskHex"];
	        this.rollingVerdict = source["rollingVerdict"];
	        this.rollingNote = source["rollingNote"];
	        this.rows = this.convertValues(source["rows"], MultiSignalBitRow);
	        this.ranges = this.convertValues(source["ranges"], SignalBitRange);
	        this.summary = source["summary"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class NetworkInterfaceIP {
	    interface: string;
	    ip: string;
	    cidr: string;
	    isVpn: boolean;
	
	    static createFrom(source: any = {}) {
	        return new NetworkInterfaceIP(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.interface = source["interface"];
	        this.ip = source["ip"];
	        this.cidr = source["cidr"];
	        this.isVpn = source["isVpn"];
	    }
	}
	
	export class NfcWriteNdefRequest {
	    recordType: string;
	    content: string;
	    language?: string;
	    confirmWrite: boolean;
	
	    static createFrom(source: any = {}) {
	        return new NfcWriteNdefRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.recordType = source["recordType"];
	        this.content = source["content"];
	        this.language = source["language"];
	        this.confirmWrite = source["confirmWrite"];
	    }
	}
	export class NmapImportOptions {
	    engagementId?: string;
	    groupId?: string;
	    createHostRecords: boolean;
	    createPortNotes: boolean;
	    createSummaryNotes: boolean;
	    createPortFindings: boolean;
	    onlyUpHosts: boolean;
	    tagPrefix?: string;
	    targetZoneId?: string;
	    autoCreateZone?: boolean;
	    newZoneName?: string;
	    newZoneKind?: string;
	    pivotHostId?: string;
	    pivotEdgeLabel?: string;
	    autoDetectRoles?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new NmapImportOptions(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.engagementId = source["engagementId"];
	        this.groupId = source["groupId"];
	        this.createHostRecords = source["createHostRecords"];
	        this.createPortNotes = source["createPortNotes"];
	        this.createSummaryNotes = source["createSummaryNotes"];
	        this.createPortFindings = source["createPortFindings"];
	        this.onlyUpHosts = source["onlyUpHosts"];
	        this.tagPrefix = source["tagPrefix"];
	        this.targetZoneId = source["targetZoneId"];
	        this.autoCreateZone = source["autoCreateZone"];
	        this.newZoneName = source["newZoneName"];
	        this.newZoneKind = source["newZoneKind"];
	        this.pivotHostId = source["pivotHostId"];
	        this.pivotEdgeLabel = source["pivotEdgeLabel"];
	        this.autoDetectRoles = source["autoDetectRoles"];
	    }
	}
	export class NmapImportRequest {
	    xmlContent: string;
	    options: NmapImportOptions;
	
	    static createFrom(source: any = {}) {
	        return new NmapImportRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.xmlContent = source["xmlContent"];
	        this.options = this.convertValues(source["options"], NmapImportOptions);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class NmapImportSummary {
	    createdHosts: number;
	    updatedHosts: number;
	    createdNotes: number;
	    createdPortNotes: number;
	    createdPortFindings: number;
	    updatedPortFindings?: number;
	    createdZones?: number;
	    createdEdges?: number;
	    hostIds: string[];
	    scanKind: string;
	    message: string;
	
	    static createFrom(source: any = {}) {
	        return new NmapImportSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.createdHosts = source["createdHosts"];
	        this.updatedHosts = source["updatedHosts"];
	        this.createdNotes = source["createdNotes"];
	        this.createdPortNotes = source["createdPortNotes"];
	        this.createdPortFindings = source["createdPortFindings"];
	        this.updatedPortFindings = source["updatedPortFindings"];
	        this.createdZones = source["createdZones"];
	        this.createdEdges = source["createdEdges"];
	        this.hostIds = source["hostIds"];
	        this.scanKind = source["scanKind"];
	        this.message = source["message"];
	    }
	}
	export class ParsedNmapPort {
	    port: number;
	    protocol: string;
	    state: string;
	    reason: string;
	    service: string;
	    product: string;
	    version: string;
	    extraInfo: string;
	    osType: string;
	    cpes: string[];
	    scripts: Record<string, string>;
	
	    static createFrom(source: any = {}) {
	        return new ParsedNmapPort(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.port = source["port"];
	        this.protocol = source["protocol"];
	        this.state = source["state"];
	        this.reason = source["reason"];
	        this.service = source["service"];
	        this.product = source["product"];
	        this.version = source["version"];
	        this.extraInfo = source["extraInfo"];
	        this.osType = source["osType"];
	        this.cpes = source["cpes"];
	        this.scripts = source["scripts"];
	    }
	}
	export class ParsedNmapHost {
	    ipv4: string;
	    ipv6: string;
	    mac: string;
	    macVendor: string;
	    hostnames: string[];
	    primaryName: string;
	    state: string;
	    reason: string;
	    osName: string;
	    osAccuracy: string;
	    openPorts: ParsedNmapPort[];
	    filteredPorts: ParsedNmapPort[];
	    closedCount: number;
	    filteredCount: number;
	    isAliveOnly: boolean;
	    suggestedRole?: string;
	    suggestedRoles?: string[];
	    suggestedOs?: string;
	    suggestedDomain?: string;
	    suggestedSubnet?: string;
	
	    static createFrom(source: any = {}) {
	        return new ParsedNmapHost(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ipv4 = source["ipv4"];
	        this.ipv6 = source["ipv6"];
	        this.mac = source["mac"];
	        this.macVendor = source["macVendor"];
	        this.hostnames = source["hostnames"];
	        this.primaryName = source["primaryName"];
	        this.state = source["state"];
	        this.reason = source["reason"];
	        this.osName = source["osName"];
	        this.osAccuracy = source["osAccuracy"];
	        this.openPorts = this.convertValues(source["openPorts"], ParsedNmapPort);
	        this.filteredPorts = this.convertValues(source["filteredPorts"], ParsedNmapPort);
	        this.closedCount = source["closedCount"];
	        this.filteredCount = source["filteredCount"];
	        this.isAliveOnly = source["isAliveOnly"];
	        this.suggestedRole = source["suggestedRole"];
	        this.suggestedRoles = source["suggestedRoles"];
	        this.suggestedOs = source["suggestedOs"];
	        this.suggestedDomain = source["suggestedDomain"];
	        this.suggestedSubnet = source["suggestedSubnet"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class NmapScanResult {
	    scanner: string;
	    args: string;
	    version: string;
	    startStr: string;
	    summary: string;
	    elapsedSecs: string;
	    scanKind: string;
	    totalHosts: number;
	    upHostsCount: number;
	    downHostsCount: number;
	    totalOpenPorts: number;
	    hosts: ParsedNmapHost[];
	
	    static createFrom(source: any = {}) {
	        return new NmapScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.scanner = source["scanner"];
	        this.args = source["args"];
	        this.version = source["version"];
	        this.startStr = source["startStr"];
	        this.summary = source["summary"];
	        this.elapsedSecs = source["elapsedSecs"];
	        this.scanKind = source["scanKind"];
	        this.totalHosts = source["totalHosts"];
	        this.upHostsCount = source["upHostsCount"];
	        this.downHostsCount = source["downHostsCount"];
	        this.totalOpenPorts = source["totalOpenPorts"];
	        this.hosts = this.convertValues(source["hosts"], ParsedNmapHost);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class NotePageSummary {
	    id: string;
	    hostId?: string;
	    engagementId?: string;
	    parentId?: string;
	    isFolder: boolean;
	    title: string;
	    type: string;
	    order: number;
	    snippet?: string;
	    // Go type: time
	    createdAt: any;
	    // Go type: time
	    updatedAt: any;
	
	    static createFrom(source: any = {}) {
	        return new NotePageSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.hostId = source["hostId"];
	        this.engagementId = source["engagementId"];
	        this.parentId = source["parentId"];
	        this.isFolder = source["isFolder"];
	        this.title = source["title"];
	        this.type = source["type"];
	        this.order = source["order"];
	        this.snippet = source["snippet"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
	        this.updatedAt = this.convertValues(source["updatedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class NoteSearchResult {
	    note: NotePageSummary;
	    matchSnippet: string;
	    matchCount: number;
	
	    static createFrom(source: any = {}) {
	        return new NoteSearchResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.note = this.convertValues(source["note"], NotePageSummary);
	        this.matchSnippet = source["matchSnippet"];
	        this.matchCount = source["matchCount"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Nrf24ChannelActivity {
	    channel: number;
	    freqMHz: number;
	    energyHits: number;
	    addresses?: string[];
	
	    static createFrom(source: any = {}) {
	        return new Nrf24ChannelActivity(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.channel = source["channel"];
	        this.freqMHz = source["freqMHz"];
	        this.energyHits = source["energyHits"];
	        this.addresses = source["addresses"];
	    }
	}
	export class Nrf24Packet {
	    receivedAt: string;
	    channel: number;
	    freqMHz: number;
	    addressHex: string;
	    dataRate: string;
	    payloadHex: string;
	    payloadAscii: string;
	    crc16Hex: string;
	    deviceHint: string;
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new Nrf24Packet(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.receivedAt = source["receivedAt"];
	        this.channel = source["channel"];
	        this.freqMHz = source["freqMHz"];
	        this.addressHex = source["addressHex"];
	        this.dataRate = source["dataRate"];
	        this.payloadHex = source["payloadHex"];
	        this.payloadAscii = source["payloadAscii"];
	        this.crc16Hex = source["crc16Hex"];
	        this.deviceHint = source["deviceHint"];
	        this.summary = source["summary"];
	    }
	}
	export class Nrf24ScanResult {
	    scannedAt: string;
	    boardId?: string;
	    activeChannels: Nrf24ChannelActivity[];
	    detectedDevices: Nrf24Packet[];
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new Nrf24ScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.scannedAt = source["scannedAt"];
	        this.boardId = source["boardId"];
	        this.activeChannels = this.convertValues(source["activeChannels"], Nrf24ChannelActivity);
	        this.detectedDevices = this.convertValues(source["detectedDevices"], Nrf24Packet);
	        this.summary = source["summary"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Nrf24TxRequest {
	    channel: number;
	    addressHex: string;
	    dataRate: string;
	    payloadHex?: string;
	    payloadText?: string;
	
	    static createFrom(source: any = {}) {
	        return new Nrf24TxRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.channel = source["channel"];
	        this.addressHex = source["addressHex"];
	        this.dataRate = source["dataRate"];
	        this.payloadHex = source["payloadHex"];
	        this.payloadText = source["payloadText"];
	    }
	}
	
	export class PaneItem {
	    id: string;
	    sessionId: string;
	    hostId?: string;
	    title: string;
	    cwd?: string;
	    paneType?: string;
	    notesHostId?: string;
	    sftpSessionId?: string;
	    editSessionId?: string;
	    editRemotePath?: string;
	
	    static createFrom(source: any = {}) {
	        return new PaneItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.sessionId = source["sessionId"];
	        this.hostId = source["hostId"];
	        this.title = source["title"];
	        this.cwd = source["cwd"];
	        this.paneType = source["paneType"];
	        this.notesHostId = source["notesHostId"];
	        this.sftpSessionId = source["sftpSessionId"];
	        this.editSessionId = source["editSessionId"];
	        this.editRemotePath = source["editRemotePath"];
	    }
	}
	
	
	export class PassiveIotDevice {
	    id: string;
	    protocol: string;
	    name: string;
	    ip?: string;
	    port?: number;
	    category: string;
	    vendor?: string;
	    endpoints?: string[];
	    details?: string;
	    securityHints?: string[];
	    discoveredAt: string;
	
	    static createFrom(source: any = {}) {
	        return new PassiveIotDevice(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.protocol = source["protocol"];
	        this.name = source["name"];
	        this.ip = source["ip"];
	        this.port = source["port"];
	        this.category = source["category"];
	        this.vendor = source["vendor"];
	        this.endpoints = source["endpoints"];
	        this.details = source["details"];
	        this.securityHints = source["securityHints"];
	        this.discoveredAt = source["discoveredAt"];
	    }
	}
	export class PassiveIotDiscoveryResult {
	    scannedAt: string;
	    source: string;
	    durationMs: number;
	    cameraCount: number;
	    smartIotCount: number;
	    beaconCount: number;
	    devices: PassiveIotDevice[];
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new PassiveIotDiscoveryResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.scannedAt = source["scannedAt"];
	        this.source = source["source"];
	        this.durationMs = source["durationMs"];
	        this.cameraCount = source["cameraCount"];
	        this.smartIotCount = source["smartIotCount"];
	        this.beaconCount = source["beaconCount"];
	        this.devices = this.convertValues(source["devices"], PassiveIotDevice);
	        this.summary = source["summary"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PayloadFileConfig {
	    filePath: string;
	    templateCount: number;
	    exists: boolean;
	    lastModified?: string;
	
	    static createFrom(source: any = {}) {
	        return new PayloadFileConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.filePath = source["filePath"];
	        this.templateCount = source["templateCount"];
	        this.exists = source["exists"];
	        this.lastModified = source["lastModified"];
	    }
	}
	export class PayloadRenderOptions {
	    templateId: string;
	    lhost: string;
	    lport: number;
	    encoding?: string;
	    customVars?: Record<string, string>;
	
	    static createFrom(source: any = {}) {
	        return new PayloadRenderOptions(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.templateId = source["templateId"];
	        this.lhost = source["lhost"];
	        this.lport = source["lport"];
	        this.encoding = source["encoding"];
	        this.customVars = source["customVars"];
	    }
	}
	export class PayloadRenderResult {
	    templateId: string;
	    rawCommand: string;
	    rendered: string;
	    encoding: string;
	    opsecWarnings?: string[];
	    resolvedVars: Record<string, string>;
	
	    static createFrom(source: any = {}) {
	        return new PayloadRenderResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.templateId = source["templateId"];
	        this.rawCommand = source["rawCommand"];
	        this.rendered = source["rendered"];
	        this.encoding = source["encoding"];
	        this.opsecWarnings = source["opsecWarnings"];
	        this.resolvedVars = source["resolvedVars"];
	    }
	}
	export class PayloadTemplate {
	    id: string;
	    name: string;
	    description?: string;
	    os: string;
	    shell: string;
	    kind: string;
	    command: string;
	    defaultPort?: number;
	    variables?: SnippetVariable[];
	    tags?: string[];
	    opsecRisk?: string;
	    notes?: string;
	
	    static createFrom(source: any = {}) {
	        return new PayloadTemplate(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.description = source["description"];
	        this.os = source["os"];
	        this.shell = source["shell"];
	        this.kind = source["kind"];
	        this.command = source["command"];
	        this.defaultPort = source["defaultPort"];
	        this.variables = this.convertValues(source["variables"], SnippetVariable);
	        this.tags = source["tags"];
	        this.opsecRisk = source["opsecRisk"];
	        this.notes = source["notes"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PinValidationIssue {
	    role: string;
	    pin: number;
	    severity: string;
	    message: string;
	
	    static createFrom(source: any = {}) {
	        return new PinValidationIssue(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.role = source["role"];
	        this.pin = source["pin"];
	        this.severity = source["severity"];
	        this.message = source["message"];
	    }
	}
	export class PivotBinaryStatus {
	    tool: string;
	    found: boolean;
	    binaryName: string;
	    path?: string;
	
	    static createFrom(source: any = {}) {
	        return new PivotBinaryStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.tool = source["tool"];
	        this.found = source["found"];
	        this.binaryName = source["binaryName"];
	        this.path = source["path"];
	    }
	}
	export class PivotCommandSet {
	    tool: string;
	    lhost: string;
	    proxyCommand: string;
	    setupCommands?: string[];
	    routeCommands?: string[];
	    consoleCommands?: string[];
	    linuxAgentCmd: string;
	    windowsAgentCmd: string;
	    proxychainsLine?: string;
	    opsecWarnings?: string[];
	
	    static createFrom(source: any = {}) {
	        return new PivotCommandSet(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.tool = source["tool"];
	        this.lhost = source["lhost"];
	        this.proxyCommand = source["proxyCommand"];
	        this.setupCommands = source["setupCommands"];
	        this.routeCommands = source["routeCommands"];
	        this.consoleCommands = source["consoleCommands"];
	        this.linuxAgentCmd = source["linuxAgentCmd"];
	        this.windowsAgentCmd = source["windowsAgentCmd"];
	        this.proxychainsLine = source["proxychainsLine"];
	        this.opsecWarnings = source["opsecWarnings"];
	    }
	}
	
	
	export class ProbeTargetResult {
	    routeId?: string;
	    routeName?: string;
	    routeKind?: string;
	    target: string;
	    viaProxy?: string;
	    status: string;
	    reachable: boolean;
	    latencyMs: number;
	    detail: string;
	    checkedAt: string;
	
	    static createFrom(source: any = {}) {
	        return new ProbeTargetResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.routeId = source["routeId"];
	        this.routeName = source["routeName"];
	        this.routeKind = source["routeKind"];
	        this.target = source["target"];
	        this.viaProxy = source["viaProxy"];
	        this.status = source["status"];
	        this.reachable = source["reachable"];
	        this.latencyMs = source["latencyMs"];
	        this.detail = source["detail"];
	        this.checkedAt = source["checkedAt"];
	    }
	}
	
	export class ProxyProfileSummary {
	    id: string;
	    name: string;
	    engagementId?: string;
	    type: string;
	    jumpHostIds?: string[];
	    command?: string;
	    socksAddress?: string;
	    socksUsername?: string;
	    hasPassword?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ProxyProfileSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.engagementId = source["engagementId"];
	        this.type = source["type"];
	        this.jumpHostIds = source["jumpHostIds"];
	        this.command = source["command"];
	        this.socksAddress = source["socksAddress"];
	        this.socksUsername = source["socksUsername"];
	        this.hasPassword = source["hasPassword"];
	    }
	}
	export class ProxychainsProxyEntry {
	    type: string;
	    host: string;
	    port: number;
	    username?: string;
	    password?: string;
	    comment?: string;
	    engagementId?: string;
	
	    static createFrom(source: any = {}) {
	        return new ProxychainsProxyEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.type = source["type"];
	        this.host = source["host"];
	        this.port = source["port"];
	        this.username = source["username"];
	        this.password = source["password"];
	        this.comment = source["comment"];
	        this.engagementId = source["engagementId"];
	    }
	}
	export class ProxychainsExportOptions {
	    chainType: string;
	    proxyDNS: boolean;
	    quietMode: boolean;
	    tcpReadTimeout: number;
	    tcpConnectTimeout: number;
	    proxies: ProxychainsProxyEntry[];
	
	    static createFrom(source: any = {}) {
	        return new ProxychainsExportOptions(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.chainType = source["chainType"];
	        this.proxyDNS = source["proxyDNS"];
	        this.quietMode = source["quietMode"];
	        this.tcpReadTimeout = source["tcpReadTimeout"];
	        this.tcpConnectTimeout = source["tcpConnectTimeout"];
	        this.proxies = this.convertValues(source["proxies"], ProxychainsProxyEntry);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class PulseDiffResult {
	    pulseCountA: number;
	    pulseCountB: number;
	    durationDeltaMs: number;
	    maxDeviationUs: number;
	    avgDeviationUs: number;
	    matchPercent: number;
	    protocolMatches: boolean;
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new PulseDiffResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.pulseCountA = source["pulseCountA"];
	        this.pulseCountB = source["pulseCountB"];
	        this.durationDeltaMs = source["durationDeltaMs"];
	        this.maxDeviationUs = source["maxDeviationUs"];
	        this.avgDeviationUs = source["avgDeviationUs"];
	        this.matchPercent = source["matchPercent"];
	        this.protocolMatches = source["protocolMatches"];
	        this.summary = source["summary"];
	    }
	}
	export class PwmConfig {
	    pin: number;
	    freqHz: number;
	    dutyPct: number;
	
	    static createFrom(source: any = {}) {
	        return new PwmConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.pin = source["pin"];
	        this.freqHz = source["freqHz"];
	        this.dutyPct = source["dutyPct"];
	    }
	}
	
	export class QuickForwardResult {
	    tunnelId: string;
	    ruleId?: string;
	    localAddr: string;
	    localPort: number;
	    targetHost: string;
	    targetPort: number;
	    savedRule: boolean;
	
	    static createFrom(source: any = {}) {
	        return new QuickForwardResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.tunnelId = source["tunnelId"];
	        this.ruleId = source["ruleId"];
	        this.localAddr = source["localAddr"];
	        this.localPort = source["localPort"];
	        this.targetHost = source["targetHost"];
	        this.targetPort = source["targetPort"];
	        this.savedRule = source["savedRule"];
	    }
	}
	export class QuickhackCodeBundle {
	    bridgeJson: string;
	    arduinoIno: string;
	    flipperExport: string;
	    flipperExt: string;
	    rawSummary: string;
	
	    static createFrom(source: any = {}) {
	        return new QuickhackCodeBundle(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.bridgeJson = source["bridgeJson"];
	        this.arduinoIno = source["arduinoIno"];
	        this.flipperExport = source["flipperExport"];
	        this.flipperExt = source["flipperExt"];
	        this.rawSummary = source["rawSummary"];
	    }
	}
	export class QuickhackItem {
	    id: string;
	    name: string;
	    kind: string;
	    category: string;
	    builtIn?: boolean;
	    description: string;
	    howItWorks: string;
	    setupNotes?: string;
	    requiredModules?: string[];
	    requiredPins?: string[];
	    action: string;
	    activeTx?: boolean;
	    deckSlot?: number;
	    triggerMode?: string;
	    intervalSec?: number;
	    capture?: SignalCapture;
	    parameters?: Record<string, string>;
	    tags?: string[];
	    updatedAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new QuickhackItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.category = source["category"];
	        this.builtIn = source["builtIn"];
	        this.description = source["description"];
	        this.howItWorks = source["howItWorks"];
	        this.setupNotes = source["setupNotes"];
	        this.requiredModules = source["requiredModules"];
	        this.requiredPins = source["requiredPins"];
	        this.action = source["action"];
	        this.activeTx = source["activeTx"];
	        this.deckSlot = source["deckSlot"];
	        this.triggerMode = source["triggerMode"];
	        this.intervalSec = source["intervalSec"];
	        this.capture = this.convertValues(source["capture"], SignalCapture);
	        this.parameters = source["parameters"];
	        this.tags = source["tags"];
	        this.updatedAt = source["updatedAt"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RawTcpConfig {
	    host: string;
	    port: number;
	    lineMode: boolean;
	    lineEnding: string;
	    timeoutSec: number;
	
	    static createFrom(source: any = {}) {
	        return new RawTcpConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.host = source["host"];
	        this.port = source["port"];
	        this.lineMode = source["lineMode"];
	        this.lineEnding = source["lineEnding"];
	        this.timeoutSec = source["timeoutSec"];
	    }
	}
	export class RawTcpListenerConfig {
	    port: number;
	    bindAddress: string;
	    autoSpawnTab: boolean;
	
	    static createFrom(source: any = {}) {
	        return new RawTcpListenerConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.port = source["port"];
	        this.bindAddress = source["bindAddress"];
	        this.autoSpawnTab = source["autoSpawnTab"];
	    }
	}
	export class RawTcpListenerInfo {
	    id: string;
	    port: number;
	    bindAddress: string;
	    status: string;
	    // Go type: time
	    startedAt: any;
	    totalCatches: number;
	
	    static createFrom(source: any = {}) {
	        return new RawTcpListenerInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.port = source["port"];
	        this.bindAddress = source["bindAddress"];
	        this.status = source["status"];
	        this.startedAt = this.convertValues(source["startedAt"], null);
	        this.totalCatches = source["totalCatches"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class RemoteConflictInfo {
	    hasConflict: boolean;
	    remotePath: string;
	    initialModTime: number;
	    remoteModTime: number;
	    initialSize: number;
	    remoteSize: number;
	    message: string;
	
	    static createFrom(source: any = {}) {
	        return new RemoteConflictInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hasConflict = source["hasConflict"];
	        this.remotePath = source["remotePath"];
	        this.initialModTime = source["initialModTime"];
	        this.remoteModTime = source["remoteModTime"];
	        this.initialSize = source["initialSize"];
	        this.remoteSize = source["remoteSize"];
	        this.message = source["message"];
	    }
	}
	export class RemoteDaemonInfo {
	    hostname: string;
	    os: string;
	    arch: string;
	    pid: number;
	    homeDir: string;
	    startedAt: string;
	    connectedAt: string;
	    mode: string;
	    target: string;
	    label: string;
	    socketPath?: string;
	    listenAddr?: string;
	    fingerprint?: string;
	    version: string;
	
	    static createFrom(source: any = {}) {
	        return new RemoteDaemonInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hostname = source["hostname"];
	        this.os = source["os"];
	        this.arch = source["arch"];
	        this.pid = source["pid"];
	        this.homeDir = source["homeDir"];
	        this.startedAt = source["startedAt"];
	        this.connectedAt = source["connectedAt"];
	        this.mode = source["mode"];
	        this.target = source["target"];
	        this.label = source["label"];
	        this.socketPath = source["socketPath"];
	        this.listenAddr = source["listenAddr"];
	        this.fingerprint = source["fingerprint"];
	        this.version = source["version"];
	    }
	}
	export class RemoteDaemonSSHRequest {
	    sessionId?: string;
	    hostId?: string;
	    address?: string;
	    port?: number;
	    username?: string;
	    password?: string;
	    privateKey?: string;
	    passphrase?: string;
	    socketPath?: string;
	    autoDeploy: boolean;
	    label?: string;
	
	    static createFrom(source: any = {}) {
	        return new RemoteDaemonSSHRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.hostId = source["hostId"];
	        this.address = source["address"];
	        this.port = source["port"];
	        this.username = source["username"];
	        this.password = source["password"];
	        this.privateKey = source["privateKey"];
	        this.passphrase = source["passphrase"];
	        this.socketPath = source["socketPath"];
	        this.autoDeploy = source["autoDeploy"];
	        this.label = source["label"];
	    }
	}
	export class RemoteDaemonStatus {
	    attached: boolean;
	    mode: string;
	    info?: RemoteDaemonInfo;
	    tunnels: DaemonTunnelInfo[];
	
	    static createFrom(source: any = {}) {
	        return new RemoteDaemonStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.attached = source["attached"];
	        this.mode = source["mode"];
	        this.info = this.convertValues(source["info"], RemoteDaemonInfo);
	        this.tunnels = this.convertValues(source["tunnels"], DaemonTunnelInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RemoteDaemonTLSRequest {
	    address: string;
	    token: string;
	    fingerprint: string;
	    label?: string;
	
	    static createFrom(source: any = {}) {
	        return new RemoteDaemonTLSRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.address = source["address"];
	        this.token = source["token"];
	        this.fingerprint = source["fingerprint"];
	        this.label = source["label"];
	    }
	}
	export class RemoteEditResult {
	    success: boolean;
	    conflict: boolean;
	    remoteModTime: number;
	    remoteSize: number;
	    message: string;
	
	    static createFrom(source: any = {}) {
	        return new RemoteEditResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.success = source["success"];
	        this.conflict = source["conflict"];
	        this.remoteModTime = source["remoteModTime"];
	        this.remoteSize = source["remoteSize"];
	        this.message = source["message"];
	    }
	}
	export class RemoteEditSession {
	    id: string;
	    sessionId: string;
	    remotePath: string;
	    localPath: string;
	    filename: string;
	    initialModTime: number;
	    initialSize: number;
	    initialHash: string;
	    status: string;
	    lastUploadedAt: number;
	    hasConflict: boolean;
	    errorMessage?: string;
	
	    static createFrom(source: any = {}) {
	        return new RemoteEditSession(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.sessionId = source["sessionId"];
	        this.remotePath = source["remotePath"];
	        this.localPath = source["localPath"];
	        this.filename = source["filename"];
	        this.initialModTime = source["initialModTime"];
	        this.initialSize = source["initialSize"];
	        this.initialHash = source["initialHash"];
	        this.status = source["status"];
	        this.lastUploadedAt = source["lastUploadedAt"];
	        this.hasConflict = source["hasConflict"];
	        this.errorMessage = source["errorMessage"];
	    }
	}
	export class RemoteSocketEntry {
	    proto: string;
	    state: string;
	    localAddress: string;
	    localPort: number;
	    remoteAddress?: string;
	    process?: string;
	    pid?: string;
	    isLoopback: boolean;
	    platform?: string;
	
	    static createFrom(source: any = {}) {
	        return new RemoteSocketEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.proto = source["proto"];
	        this.state = source["state"];
	        this.localAddress = source["localAddress"];
	        this.localPort = source["localPort"];
	        this.remoteAddress = source["remoteAddress"];
	        this.process = source["process"];
	        this.pid = source["pid"];
	        this.isLoopback = source["isLoopback"];
	        this.platform = source["platform"];
	    }
	}
	export class RemoteSocketScanResult {
	    sessionId: string;
	    platform: string;
	    commandUsed: string;
	    entries: RemoteSocketEntry[];
	    rawOutput?: string;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new RemoteSocketScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.platform = source["platform"];
	        this.commandUsed = source["commandUsed"];
	        this.entries = this.convertValues(source["entries"], RemoteSocketEntry);
	        this.rawOutput = source["rawOutput"];
	        this.error = source["error"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ReportTemplate {
	    id: string;
	    name: string;
	    description?: string;
	    titlePrefix?: string;
	    author?: string;
	    classification?: string;
	    executiveSummaryIntro?: string;
	    methodologyText?: string;
	    scopeNotes?: string;
	    attackPathTemplate?: string;
	    limitationsText?: string;
	    conclusionText?: string;
	    tags?: string[];
	
	    static createFrom(source: any = {}) {
	        return new ReportTemplate(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.description = source["description"];
	        this.titlePrefix = source["titlePrefix"];
	        this.author = source["author"];
	        this.classification = source["classification"];
	        this.executiveSummaryIntro = source["executiveSummaryIntro"];
	        this.methodologyText = source["methodologyText"];
	        this.scopeNotes = source["scopeNotes"];
	        this.attackPathTemplate = source["attackPathTemplate"];
	        this.limitationsText = source["limitationsText"];
	        this.conclusionText = source["conclusionText"];
	        this.tags = source["tags"];
	    }
	}
	export class ReportExportRequest {
	    engagementId?: string;
	    hostId?: string;
	    format: string;
	    templateId?: string;
	    reportTemplate?: ReportTemplate;
	    reportDraft?: ReportDraft;
	    splitByHost?: boolean;
	    includeInternalEvidence?: boolean;
	    includePortFindings: boolean;
	    includeUnlinkedEvidence: boolean;
	    includeLinkedNotes: boolean;
	    includeTimeline?: boolean;
	    includeCleanupLedger?: boolean;
	    outputDir?: string;
	
	    static createFrom(source: any = {}) {
	        return new ReportExportRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.engagementId = source["engagementId"];
	        this.hostId = source["hostId"];
	        this.format = source["format"];
	        this.templateId = source["templateId"];
	        this.reportTemplate = this.convertValues(source["reportTemplate"], ReportTemplate);
	        this.reportDraft = this.convertValues(source["reportDraft"], ReportDraft);
	        this.splitByHost = source["splitByHost"];
	        this.includeInternalEvidence = source["includeInternalEvidence"];
	        this.includePortFindings = source["includePortFindings"];
	        this.includeUnlinkedEvidence = source["includeUnlinkedEvidence"];
	        this.includeLinkedNotes = source["includeLinkedNotes"];
	        this.includeTimeline = source["includeTimeline"];
	        this.includeCleanupLedger = source["includeCleanupLedger"];
	        this.outputDir = source["outputDir"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ReportWrittenFile {
	    hostId?: string;
	    hostLabel: string;
	    fileName: string;
	    filePath: string;
	    sha256: string;
	    bytes: number;
	
	    static createFrom(source: any = {}) {
	        return new ReportWrittenFile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hostId = source["hostId"];
	        this.hostLabel = source["hostLabel"];
	        this.fileName = source["fileName"];
	        this.filePath = source["filePath"];
	        this.sha256 = source["sha256"];
	        this.bytes = source["bytes"];
	    }
	}
	export class ReportExportResult {
	    format: string;
	    fileName: string;
	    content: string;
	    contentBase64?: string;
	    contentSha256: string;
	    findingsCount: number;
	    evidenceCount: number;
	    hostCount: number;
	    internalExcluded: number;
	    writtenFiles?: ReportWrittenFile[];
	
	    static createFrom(source: any = {}) {
	        return new ReportExportResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.format = source["format"];
	        this.fileName = source["fileName"];
	        this.content = source["content"];
	        this.contentBase64 = source["contentBase64"];
	        this.contentSha256 = source["contentSha256"];
	        this.findingsCount = source["findingsCount"];
	        this.evidenceCount = source["evidenceCount"];
	        this.hostCount = source["hostCount"];
	        this.internalExcluded = source["internalExcluded"];
	        this.writtenFiles = this.convertValues(source["writtenFiles"], ReportWrittenFile);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ReportReadinessIssue {
	    id: string;
	    severity: string;
	    category: string;
	    title: string;
	    detail: string;
	    targetType?: string;
	    targetId?: string;
	
	    static createFrom(source: any = {}) {
	        return new ReportReadinessIssue(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.severity = source["severity"];
	        this.category = source["category"];
	        this.title = source["title"];
	        this.detail = source["detail"];
	        this.targetType = source["targetType"];
	        this.targetId = source["targetId"];
	    }
	}
	export class ReportReadinessReport {
	    score: number;
	    ready: boolean;
	    errorCount: number;
	    warningCount: number;
	    infoCount: number;
	    openCleanup: number;
	    draftFindings: number;
	    totalFindings: number;
	    totalEvidence: number;
	    unlinkedEvidenceCount: number;
	    issues: ReportReadinessIssue[];
	
	    static createFrom(source: any = {}) {
	        return new ReportReadinessReport(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.score = source["score"];
	        this.ready = source["ready"];
	        this.errorCount = source["errorCount"];
	        this.warningCount = source["warningCount"];
	        this.infoCount = source["infoCount"];
	        this.openCleanup = source["openCleanup"];
	        this.draftFindings = source["draftFindings"];
	        this.totalFindings = source["totalFindings"];
	        this.totalEvidence = source["totalEvidence"];
	        this.unlinkedEvidenceCount = source["unlinkedEvidenceCount"];
	        this.issues = this.convertValues(source["issues"], ReportReadinessIssue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class RfidNfcTag {
	    id: string;
	    band: string;
	    standard: string;
	    uidHex: string;
	    atqaHex?: string;
	    sakHex?: string;
	    facilityCode?: number;
	    cardNumber?: number;
	    checksumValid: boolean;
	    writable: boolean;
	    ndefType?: string;
	    ndefSummary?: string;
	    ndefPayload?: string;
	    pagesHex?: string[];
	    rawHex?: string;
	    readAt?: string;
	    boardId?: string;
	
	    static createFrom(source: any = {}) {
	        return new RfidNfcTag(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.band = source["band"];
	        this.standard = source["standard"];
	        this.uidHex = source["uidHex"];
	        this.atqaHex = source["atqaHex"];
	        this.sakHex = source["sakHex"];
	        this.facilityCode = source["facilityCode"];
	        this.cardNumber = source["cardNumber"];
	        this.checksumValid = source["checksumValid"];
	        this.writable = source["writable"];
	        this.ndefType = source["ndefType"];
	        this.ndefSummary = source["ndefSummary"];
	        this.ndefPayload = source["ndefPayload"];
	        this.pagesHex = source["pagesHex"];
	        this.rawHex = source["rawHex"];
	        this.readAt = source["readAt"];
	        this.boardId = source["boardId"];
	    }
	}
	export class RfidWriteRequest {
	    standard: string;
	    uidHex: string;
	    confirmWrite: boolean;
	
	    static createFrom(source: any = {}) {
	        return new RfidWriteRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.standard = source["standard"];
	        this.uidHex = source["uidHex"];
	        this.confirmWrite = source["confirmWrite"];
	    }
	}
	export class RouteCheckRequest {
	    routeIds?: string[];
	    engagementId?: string;
	    checkMode: string;
	    socksProxyAddr?: string;
	    customTargets?: string[];
	    throttleMs: number;
	    timeoutMs: number;
	    confirmActiveTraffic?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new RouteCheckRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.routeIds = source["routeIds"];
	        this.engagementId = source["engagementId"];
	        this.checkMode = source["checkMode"];
	        this.socksProxyAddr = source["socksProxyAddr"];
	        this.customTargets = source["customTargets"];
	        this.throttleMs = source["throttleMs"];
	        this.timeoutMs = source["timeoutMs"];
	        this.confirmActiveTraffic = source["confirmActiveTraffic"];
	    }
	}
	export class RouteHealthEntry {
	    id: string;
	    sourceType: string;
	    name: string;
	    kind: string;
	    bindEndpoint?: string;
	    targetEndpoint?: string;
	    subnets?: string[];
	    hops?: string[];
	    status: string;
	    runtimeState: string;
	    metaSummary?: string;
	    ligoloAgents?: string[];
	    bytesTransferred?: number;
	    errorMsg?: string;
	    probes?: ProbeTargetResult[];
	    lastCheck: string;
	
	    static createFrom(source: any = {}) {
	        return new RouteHealthEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.sourceType = source["sourceType"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.bindEndpoint = source["bindEndpoint"];
	        this.targetEndpoint = source["targetEndpoint"];
	        this.subnets = source["subnets"];
	        this.hops = source["hops"];
	        this.status = source["status"];
	        this.runtimeState = source["runtimeState"];
	        this.metaSummary = source["metaSummary"];
	        this.ligoloAgents = source["ligoloAgents"];
	        this.bytesTransferred = source["bytesTransferred"];
	        this.errorMsg = source["errorMsg"];
	        this.probes = this.convertValues(source["probes"], ProbeTargetResult);
	        this.lastCheck = source["lastCheck"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RouteHealthReport {
	    reportId: string;
	    checkedAt: string;
	    checkMode: string;
	    socksProxyAddr?: string;
	    throttleMs: number;
	    timeoutMs: number;
	    totalRoutes: number;
	    healthyRoutes: number;
	    degradedRoutes: number;
	    downRoutes: number;
	    probesExecuted: number;
	    probesSucceeded: number;
	    durationMs: number;
	    entries: RouteHealthEntry[];
	    opsecWarnings?: string[];
	
	    static createFrom(source: any = {}) {
	        return new RouteHealthReport(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.reportId = source["reportId"];
	        this.checkedAt = source["checkedAt"];
	        this.checkMode = source["checkMode"];
	        this.socksProxyAddr = source["socksProxyAddr"];
	        this.throttleMs = source["throttleMs"];
	        this.timeoutMs = source["timeoutMs"];
	        this.totalRoutes = source["totalRoutes"];
	        this.healthyRoutes = source["healthyRoutes"];
	        this.degradedRoutes = source["degradedRoutes"];
	        this.downRoutes = source["downRoutes"];
	        this.probesExecuted = source["probesExecuted"];
	        this.probesSucceeded = source["probesSucceeded"];
	        this.durationMs = source["durationMs"];
	        this.entries = this.convertValues(source["entries"], RouteHealthEntry);
	        this.opsecWarnings = source["opsecWarnings"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SSHConfigHostEntry {
	    hostAlias: string;
	    hostName: string;
	    user: string;
	    port: number;
	    identityFile: string;
	    proxyJump: string[];
	    proxyCommand?: string;
	
	    static createFrom(source: any = {}) {
	        return new SSHConfigHostEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hostAlias = source["hostAlias"];
	        this.hostName = source["hostName"];
	        this.user = source["user"];
	        this.port = source["port"];
	        this.identityFile = source["identityFile"];
	        this.proxyJump = source["proxyJump"];
	        this.proxyCommand = source["proxyCommand"];
	    }
	}
	export class SSHConfigParseResult {
	    entries: SSHConfigHostEntry[];
	    warnings: string[];
	
	    static createFrom(source: any = {}) {
	        return new SSHConfigParseResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.entries = this.convertValues(source["entries"], SSHConfigHostEntry);
	        this.warnings = source["warnings"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class SdrDecodedPacket {
	    id: string;
	    timestamp: string;
	    model: string;
	    protocol?: string;
	    frequencyMHz: number;
	    modulation?: string;
	    rssi?: number;
	    summary: string;
	    fields?: Record<string, string>;
	    rawJson?: string;
	    capture?: SignalCapture;
	
	    static createFrom(source: any = {}) {
	        return new SdrDecodedPacket(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.timestamp = source["timestamp"];
	        this.model = source["model"];
	        this.protocol = source["protocol"];
	        this.frequencyMHz = source["frequencyMHz"];
	        this.modulation = source["modulation"];
	        this.rssi = source["rssi"];
	        this.summary = source["summary"];
	        this.fields = source["fields"];
	        this.rawJson = source["rawJson"];
	        this.capture = this.convertValues(source["capture"], SignalCapture);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SdrExtractRequest {
	    centerFreqMHz: number;
	    targetFreqMHz: number;
	    sampleRateHz: number;
	    bandwidthHz?: number;
	    durationMs?: number;
	    source: string;
	    tcpAddr?: string;
	
	    static createFrom(source: any = {}) {
	        return new SdrExtractRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.centerFreqMHz = source["centerFreqMHz"];
	        this.targetFreqMHz = source["targetFreqMHz"];
	        this.sampleRateHz = source["sampleRateHz"];
	        this.bandwidthHz = source["bandwidthHz"];
	        this.durationMs = source["durationMs"];
	        this.source = source["source"];
	        this.tcpAddr = source["tcpAddr"];
	    }
	}
	export class SdrSpectrumConfig {
	    centerFreqMHz: number;
	    sampleRateHz: number;
	    gainDb: number;
	    fftSize: number;
	    source: string;
	    tcpAddr?: string;
	
	    static createFrom(source: any = {}) {
	        return new SdrSpectrumConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.centerFreqMHz = source["centerFreqMHz"];
	        this.sampleRateHz = source["sampleRateHz"];
	        this.gainDb = source["gainDb"];
	        this.fftSize = source["fftSize"];
	        this.source = source["source"];
	        this.tcpAddr = source["tcpAddr"];
	    }
	}
	export class SdrStatus {
	    spectrumRunning: boolean;
	    rtl433Running: boolean;
	    activeConfig: SdrSpectrumConfig;
	    rtl433FreqMHz?: number;
	    lastError?: string;
	
	    static createFrom(source: any = {}) {
	        return new SdrStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.spectrumRunning = source["spectrumRunning"];
	        this.rtl433Running = source["rtl433Running"];
	        this.activeConfig = this.convertValues(source["activeConfig"], SdrSpectrumConfig);
	        this.rtl433FreqMHz = source["rtl433FreqMHz"];
	        this.lastError = source["lastError"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SdrSweepConfig {
	    startFreqMHz: number;
	    stopFreqMHz: number;
	    stepMHz: number;
	    sampleRateHz: number;
	    source: string;
	    tcpAddr?: string;
	
	    static createFrom(source: any = {}) {
	        return new SdrSweepConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.startFreqMHz = source["startFreqMHz"];
	        this.stopFreqMHz = source["stopFreqMHz"];
	        this.stepMHz = source["stepMHz"];
	        this.sampleRateHz = source["sampleRateHz"];
	        this.source = source["source"];
	        this.tcpAddr = source["tcpAddr"];
	    }
	}
	export class SdrSweepPoint {
	    freqMHz: number;
	    peakDb: number;
	    noiseDb: number;
	    snrDb: number;
	
	    static createFrom(source: any = {}) {
	        return new SdrSweepPoint(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.freqMHz = source["freqMHz"];
	        this.peakDb = source["peakDb"];
	        this.noiseDb = source["noiseDb"];
	        this.snrDb = source["snrDb"];
	    }
	}
	export class SdrSweepResult {
	    startFreqMHz: number;
	    stopFreqMHz: number;
	    stepMHz: number;
	    source: string;
	    points: SdrSweepPoint[];
	    topPeaks: SdrSweepPoint[];
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new SdrSweepResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.startFreqMHz = source["startFreqMHz"];
	        this.stopFreqMHz = source["stopFreqMHz"];
	        this.stepMHz = source["stepMHz"];
	        this.source = source["source"];
	        this.points = this.convertValues(source["points"], SdrSweepPoint);
	        this.topPeaks = this.convertValues(source["topPeaks"], SdrSweepPoint);
	        this.summary = source["summary"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SdrToolStatus {
	    rtl433Found: boolean;
	    rtl433Path?: string;
	    rtlSdrFound: boolean;
	    rtlSdrPath?: string;
	    rtlTcpFound: boolean;
	    rtlTcpPath?: string;
	    setupHint: string;
	
	    static createFrom(source: any = {}) {
	        return new SdrToolStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.rtl433Found = source["rtl433Found"];
	        this.rtl433Path = source["rtl433Path"];
	        this.rtlSdrFound = source["rtlSdrFound"];
	        this.rtlSdrPath = source["rtlSdrPath"];
	        this.rtlTcpFound = source["rtlTcpFound"];
	        this.rtlTcpPath = source["rtlTcpPath"];
	        this.setupHint = source["setupHint"];
	    }
	}
	export class SerialAutoDetectResult {
	    port: string;
	    baudRate: number;
	    confidence: string;
	    detected: boolean;
	    message: string;
	
	    static createFrom(source: any = {}) {
	        return new SerialAutoDetectResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.port = source["port"];
	        this.baudRate = source["baudRate"];
	        this.confidence = source["confidence"];
	        this.detected = source["detected"];
	        this.message = source["message"];
	    }
	}
	export class SerialConfig {
	    port: string;
	    baudRate: number;
	    dataBits: number;
	    parity: string;
	    stopBits: string;
	    flowControl: string;
	    dtr: boolean;
	    rts: boolean;
	    localEcho: boolean;
	    lineEnding: string;
	
	    static createFrom(source: any = {}) {
	        return new SerialConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.port = source["port"];
	        this.baudRate = source["baudRate"];
	        this.dataBits = source["dataBits"];
	        this.parity = source["parity"];
	        this.stopBits = source["stopBits"];
	        this.flowControl = source["flowControl"];
	        this.dtr = source["dtr"];
	        this.rts = source["rts"];
	        this.localEcho = source["localEcho"];
	        this.lineEnding = source["lineEnding"];
	    }
	}
	export class SerialPortInfo {
	    port: string;
	    description: string;
	    manufacturer: string;
	    hardwareId: string;
	    deviceType: string;
	    isUsb: boolean;
	    isConnected: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SerialPortInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.port = source["port"];
	        this.description = source["description"];
	        this.manufacturer = source["manufacturer"];
	        this.hardwareId = source["hardwareId"];
	        this.deviceType = source["deviceType"];
	        this.isUsb = source["isUsb"];
	        this.isConnected = source["isConnected"];
	    }
	}
	export class SessionLogRecord {
	    id: string;
	    sessionId: string;
	    hostId?: string;
	    hostLabel: string;
	    startedAt: string;
	    endedAt?: string;
	    filePath: string;
	    byteCount: number;
	    lineCount: number;
	    active: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SessionLogRecord(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.sessionId = source["sessionId"];
	        this.hostId = source["hostId"];
	        this.hostLabel = source["hostLabel"];
	        this.startedAt = source["startedAt"];
	        this.endedAt = source["endedAt"];
	        this.filePath = source["filePath"];
	        this.byteCount = source["byteCount"];
	        this.lineCount = source["lineCount"];
	        this.active = source["active"];
	    }
	}
	export class SessionLogStatus {
	    sessionId: string;
	    logId?: string;
	    active: boolean;
	    filePath?: string;
	    byteCount: number;
	    lineCount: number;
	
	    static createFrom(source: any = {}) {
	        return new SessionLogStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.logId = source["logId"];
	        this.active = source["active"];
	        this.filePath = source["filePath"];
	        this.byteCount = source["byteCount"];
	        this.lineCount = source["lineCount"];
	    }
	}
	export class SessionWorkingDirInfo {
	    path: string;
	    source: string;
	    canDrop: boolean;
	    exact: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SessionWorkingDirInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.source = source["source"];
	        this.canDrop = source["canDrop"];
	        this.exact = source["exact"];
	    }
	}
	export class ShellStabilizePreset {
	    id: string;
	    name: string;
	    os: string;
	    description: string;
	    command: string;
	
	    static createFrom(source: any = {}) {
	        return new ShellStabilizePreset(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.os = source["os"];
	        this.description = source["description"];
	        this.command = source["command"];
	    }
	}
	export class ShellStabilizeRequest {
	    sessionId: string;
	    method: string;
	    mode: string;
	    shellPath: string;
	    term: string;
	    cols: number;
	    rows: number;
	    lhost?: string;
	    lport?: number;
	    resetTerminal?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ShellStabilizeRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.method = source["method"];
	        this.mode = source["mode"];
	        this.shellPath = source["shellPath"];
	        this.term = source["term"];
	        this.cols = source["cols"];
	        this.rows = source["rows"];
	        this.lhost = source["lhost"];
	        this.lport = source["lport"];
	        this.resetTerminal = source["resetTerminal"];
	    }
	}
	export class SignalBitDiffResult {
	    labelA: string;
	    labelB: string;
	    bitCountA: number;
	    bitCountB: number;
	    comparedBits: number;
	    changedBitCount: number;
	    staticBitCount: number;
	    similarityPct: number;
	    bitsA: string;
	    bitsB: string;
	    diffMask: string;
	    hexA: string;
	    hexB: string;
	    xorHex: string;
	    ranges: SignalBitRange[];
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new SignalBitDiffResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.labelA = source["labelA"];
	        this.labelB = source["labelB"];
	        this.bitCountA = source["bitCountA"];
	        this.bitCountB = source["bitCountB"];
	        this.comparedBits = source["comparedBits"];
	        this.changedBitCount = source["changedBitCount"];
	        this.staticBitCount = source["staticBitCount"];
	        this.similarityPct = source["similarityPct"];
	        this.bitsA = source["bitsA"];
	        this.bitsB = source["bitsB"];
	        this.diffMask = source["diffMask"];
	        this.hexA = source["hexA"];
	        this.hexB = source["hexB"];
	        this.xorHex = source["xorHex"];
	        this.ranges = this.convertValues(source["ranges"], SignalBitRange);
	        this.summary = source["summary"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class SignalDecodedData {
	    protocol: string;
	    encoding: string;
	    bitCount: number;
	    bits: string;
	    hexBytes: string;
	    decimalValues: string;
	    asciiText: string;
	    addressSummary?: string;
	    commandSummary?: string;
	    thresholdUs?: number;
	    bit0Timing?: string;
	    bit1Timing?: string;
	    bitPeriodUs?: number;
	    headerTiming?: string;
	    note?: string;
	
	    static createFrom(source: any = {}) {
	        return new SignalDecodedData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.protocol = source["protocol"];
	        this.encoding = source["encoding"];
	        this.bitCount = source["bitCount"];
	        this.bits = source["bits"];
	        this.hexBytes = source["hexBytes"];
	        this.decimalValues = source["decimalValues"];
	        this.asciiText = source["asciiText"];
	        this.addressSummary = source["addressSummary"];
	        this.commandSummary = source["commandSummary"];
	        this.thresholdUs = source["thresholdUs"];
	        this.bit0Timing = source["bit0Timing"];
	        this.bit1Timing = source["bit1Timing"];
	        this.bitPeriodUs = source["bitPeriodUs"];
	        this.headerTiming = source["headerTiming"];
	        this.note = source["note"];
	    }
	}
	export class SignalFrameSummary {
	    index: number;
	    burstIndex: number;
	    startPulse: number;
	    endPulse: number;
	    pulseCount: number;
	    repeatCount: number;
	    durationMs: number;
	    bitCount: number;
	    protocol: string;
	    encoding: string;
	    address?: string;
	    command?: string;
	    hexBytes: string;
	    bits: string;
	    preambleInfo: string;
	    syncGapUs: number;
	    unitTimeUs: number;
	    isRepeatStub?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SignalFrameSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.index = source["index"];
	        this.burstIndex = source["burstIndex"];
	        this.startPulse = source["startPulse"];
	        this.endPulse = source["endPulse"];
	        this.pulseCount = source["pulseCount"];
	        this.repeatCount = source["repeatCount"];
	        this.durationMs = source["durationMs"];
	        this.bitCount = source["bitCount"];
	        this.protocol = source["protocol"];
	        this.encoding = source["encoding"];
	        this.address = source["address"];
	        this.command = source["command"];
	        this.hexBytes = source["hexBytes"];
	        this.bits = source["bits"];
	        this.preambleInfo = source["preambleInfo"];
	        this.syncGapUs = source["syncGapUs"];
	        this.unitTimeUs = source["unitTimeUs"];
	        this.isRepeatStub = source["isRepeatStub"];
	    }
	}
	export class SignalImportOptions {
	    name: string;
	    kind: string;
	    frequencyMHz: number;
	    modulation: string;
	    channelIndex: number;
	    invert: boolean;
	    autoSplit: boolean;
	    skipAutoCondition: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SignalImportOptions(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.frequencyMHz = source["frequencyMHz"];
	        this.modulation = source["modulation"];
	        this.channelIndex = source["channelIndex"];
	        this.invert = source["invert"];
	        this.autoSplit = source["autoSplit"];
	        this.skipAutoCondition = source["skipAutoCondition"];
	    }
	}
	export class SignalImportResult {
	    detectedFormat: string;
	    detectedChannels?: string[];
	    selectedChannel?: string;
	    totalEdges: number;
	    burstCount: number;
	    autoInverted?: boolean;
	    autoDemodulatedHz?: number;
	    primaryCapture: SignalCapture;
	    captures: SignalCapture[];
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new SignalImportResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.detectedFormat = source["detectedFormat"];
	        this.detectedChannels = source["detectedChannels"];
	        this.selectedChannel = source["selectedChannel"];
	        this.totalEdges = source["totalEdges"];
	        this.burstCount = source["burstCount"];
	        this.autoInverted = source["autoInverted"];
	        this.autoDemodulatedHz = source["autoDemodulatedHz"];
	        this.primaryCapture = this.convertValues(source["primaryCapture"], SignalCapture);
	        this.captures = this.convertValues(source["captures"], SignalCapture);
	        this.summary = source["summary"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SignalStructureAnalysis {
	    totalPulses: number;
	    totalBursts: number;
	    totalFrames: number;
	    uniqueFrameCount: number;
	    unitTimeUs: number;
	    encodingHint: string;
	    preambleSummary: string;
	    syncGapUs: number;
	    bestFrameIndex: number;
	    frames: SignalFrameSummary[];
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new SignalStructureAnalysis(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.totalPulses = source["totalPulses"];
	        this.totalBursts = source["totalBursts"];
	        this.totalFrames = source["totalFrames"];
	        this.uniqueFrameCount = source["uniqueFrameCount"];
	        this.unitTimeUs = source["unitTimeUs"];
	        this.encodingHint = source["encodingHint"];
	        this.preambleSummary = source["preambleSummary"];
	        this.syncGapUs = source["syncGapUs"];
	        this.bestFrameIndex = source["bestFrameIndex"];
	        this.frames = this.convertValues(source["frames"], SignalFrameSummary);
	        this.summary = source["summary"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SignalTimingStats {
	    pulseCount: number;
	    durationMs: number;
	    markCount: number;
	    spaceCount: number;
	    markMinUs: number;
	    markAvgUs: number;
	    markMaxUs: number;
	    spaceMinUs: number;
	    spaceAvgUs: number;
	    spaceMaxUs: number;
	    dutyPercent: number;
	    estBitrateBps: number;
	    has38kHzCarrier: boolean;
	    rawPreview: string;
	
	    static createFrom(source: any = {}) {
	        return new SignalTimingStats(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.pulseCount = source["pulseCount"];
	        this.durationMs = source["durationMs"];
	        this.markCount = source["markCount"];
	        this.spaceCount = source["spaceCount"];
	        this.markMinUs = source["markMinUs"];
	        this.markAvgUs = source["markAvgUs"];
	        this.markMaxUs = source["markMaxUs"];
	        this.spaceMinUs = source["spaceMinUs"];
	        this.spaceAvgUs = source["spaceAvgUs"];
	        this.spaceMaxUs = source["spaceMaxUs"];
	        this.dutyPercent = source["dutyPercent"];
	        this.estBitrateBps = source["estBitrateBps"];
	        this.has38kHzCarrier = source["has38kHzCarrier"];
	        this.rawPreview = source["rawPreview"];
	    }
	}
	export class SmartMeterReading {
	    standard: string;
	    manufacturer: string;
	    serialNumber: string;
	    deviceType: string;
	    version: number;
	    controlField: string;
	    accessNumber: number;
	    encrypted: boolean;
	    encryptionMode: string;
	    readings?: string[];
	    rawHex: string;
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new SmartMeterReading(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.standard = source["standard"];
	        this.manufacturer = source["manufacturer"];
	        this.serialNumber = source["serialNumber"];
	        this.deviceType = source["deviceType"];
	        this.version = source["version"];
	        this.controlField = source["controlField"];
	        this.accessNumber = source["accessNumber"];
	        this.encrypted = source["encrypted"];
	        this.encryptionMode = source["encryptionMode"];
	        this.readings = source["readings"];
	        this.rawHex = source["rawHex"];
	        this.summary = source["summary"];
	    }
	}
	
	
	
	export class SnippetChainsFileConfig {
	    filePath: string;
	    chainCount: number;
	    exists: boolean;
	    lastModified?: string;
	
	    static createFrom(source: any = {}) {
	        return new SnippetChainsFileConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.filePath = source["filePath"];
	        this.chainCount = source["chainCount"];
	        this.exists = source["exists"];
	        this.lastModified = source["lastModified"];
	    }
	}
	export class SnippetContext {
	    hostId?: string;
	    hostLabel?: string;
	    address?: string;
	    hostname?: string;
	    ip?: string;
	    port?: number;
	    username?: string;
	    workingDir?: string;
	    timestamp?: string;
	    date?: string;
	    time?: string;
	    targetId?: string;
	    targetIp?: string;
	    targetHost?: string;
	    targetRange?: string;
	    domain?: string;
	    engagementId?: string;
	    customVars?: Record<string, string>;
	
	    static createFrom(source: any = {}) {
	        return new SnippetContext(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hostId = source["hostId"];
	        this.hostLabel = source["hostLabel"];
	        this.address = source["address"];
	        this.hostname = source["hostname"];
	        this.ip = source["ip"];
	        this.port = source["port"];
	        this.username = source["username"];
	        this.workingDir = source["workingDir"];
	        this.timestamp = source["timestamp"];
	        this.date = source["date"];
	        this.time = source["time"];
	        this.targetId = source["targetId"];
	        this.targetIp = source["targetIp"];
	        this.targetHost = source["targetHost"];
	        this.targetRange = source["targetRange"];
	        this.domain = source["domain"];
	        this.engagementId = source["engagementId"];
	        this.customVars = source["customVars"];
	    }
	}
	
	export class SnippetsFileConfig {
	    filePath: string;
	    snippetCount: number;
	    exists: boolean;
	    lastModified?: string;
	
	    static createFrom(source: any = {}) {
	        return new SnippetsFileConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.filePath = source["filePath"];
	        this.snippetCount = source["snippetCount"];
	        this.exists = source["exists"];
	        this.lastModified = source["lastModified"];
	    }
	}
	export class SprayExportOptions {
	    engagementId: string;
	    credentialIds: string[];
	    format: string;
	    customUserList?: string;
	    customPasswordList?: string;
	    delimiter?: string;
	
	    static createFrom(source: any = {}) {
	        return new SprayExportOptions(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.engagementId = source["engagementId"];
	        this.credentialIds = source["credentialIds"];
	        this.format = source["format"];
	        this.customUserList = source["customUserList"];
	        this.customPasswordList = source["customPasswordList"];
	        this.delimiter = source["delimiter"];
	    }
	}
	export class SprayWarning {
	    exceedsPolicy: boolean;
	    severity: string;
	    message: string;
	    totalCombinations: number;
	    maxAttemptsPerAccount: number;
	    policyLimit: number;
	
	    static createFrom(source: any = {}) {
	        return new SprayWarning(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.exceedsPolicy = source["exceedsPolicy"];
	        this.severity = source["severity"];
	        this.message = source["message"];
	        this.totalCombinations = source["totalCombinations"];
	        this.maxAttemptsPerAccount = source["maxAttemptsPerAccount"];
	        this.policyLimit = source["policyLimit"];
	    }
	}
	export class SprayExportResult {
	    content: string;
	    lineCount: number;
	    uniqueUsers: number;
	    uniquePasswords: number;
	    warning?: SprayWarning;
	
	    static createFrom(source: any = {}) {
	        return new SprayExportResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.content = source["content"];
	        this.lineCount = source["lineCount"];
	        this.uniqueUsers = source["uniqueUsers"];
	        this.uniquePasswords = source["uniquePasswords"];
	        this.warning = this.convertValues(source["warning"], SprayWarning);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class SshKeySummary {
	    id: string;
	    label: string;
	    type: string;
	    publicKey: string;
	    fingerprint: string;
	
	    static createFrom(source: any = {}) {
	        return new SshKeySummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.type = source["type"];
	        this.publicKey = source["publicKey"];
	        this.fingerprint = source["fingerprint"];
	    }
	}
	export class WorkspaceNode {
	    type: string;
	    id: string;
	    sessionId?: string;
	    hostId?: string;
	    title?: string;
	    cwd?: string;
	    paneType?: string;
	    notesHostId?: string;
	    sftpSessionId?: string;
	    editSessionId?: string;
	    editRemotePath?: string;
	    direction?: string;
	    children?: WorkspaceNode[];
	    ratios?: number[];
	
	    static createFrom(source: any = {}) {
	        return new WorkspaceNode(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.type = source["type"];
	        this.id = source["id"];
	        this.sessionId = source["sessionId"];
	        this.hostId = source["hostId"];
	        this.title = source["title"];
	        this.cwd = source["cwd"];
	        this.paneType = source["paneType"];
	        this.notesHostId = source["notesHostId"];
	        this.sftpSessionId = source["sftpSessionId"];
	        this.editSessionId = source["editSessionId"];
	        this.editRemotePath = source["editRemotePath"];
	        this.direction = source["direction"];
	        this.children = this.convertValues(source["children"], WorkspaceNode);
	        this.ratios = source["ratios"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TabItem {
	    id: string;
	    title: string;
	    hostId?: string;
	    color?: string;
	    splitDir?: string;
	    panes?: PaneItem[];
	    rootNode?: WorkspaceNode;
	    activePaneId: string;
	    tabType?: string;
	    notesHostId?: string;
	
	    static createFrom(source: any = {}) {
	        return new TabItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.hostId = source["hostId"];
	        this.color = source["color"];
	        this.splitDir = source["splitDir"];
	        this.panes = this.convertValues(source["panes"], PaneItem);
	        this.rootNode = this.convertValues(source["rootNode"], WorkspaceNode);
	        this.activePaneId = source["activePaneId"];
	        this.tabType = source["tabType"];
	        this.notesHostId = source["notesHostId"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class TerminalFileDropResult {
	    uploadId: string;
	    destPath: string;
	    destDir: string;
	    fileName: string;
	    bytesWritten: number;
	    done: boolean;
	
	    static createFrom(source: any = {}) {
	        return new TerminalFileDropResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.uploadId = source["uploadId"];
	        this.destPath = source["destPath"];
	        this.destDir = source["destDir"];
	        this.fileName = source["fileName"];
	        this.bytesWritten = source["bytesWritten"];
	        this.done = source["done"];
	    }
	}
	
	export class TerminalSpawnOptions {
	    mode: string;
	    workingDir: string;
	    splitDir: string;
	    size: TerminalSize;
	
	    static createFrom(source: any = {}) {
	        return new TerminalSpawnOptions(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.mode = source["mode"];
	        this.workingDir = source["workingDir"];
	        this.splitDir = source["splitDir"];
	        this.size = this.convertValues(source["size"], TerminalSize);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	
	
	export class TopologySnapshot {
	    engagementId?: string;
	    zones: TopologyZone[];
	    edges: TopologyEdge[];
	    layout: TopologyLayout;
	    portFindings: PortFinding[];
	    routes: NetworkRoute[];
	
	    static createFrom(source: any = {}) {
	        return new TopologySnapshot(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.engagementId = source["engagementId"];
	        this.zones = this.convertValues(source["zones"], TopologyZone);
	        this.edges = this.convertValues(source["edges"], TopologyEdge);
	        this.layout = this.convertValues(source["layout"], TopologyLayout);
	        this.portFindings = this.convertValues(source["portFindings"], PortFinding);
	        this.routes = this.convertValues(source["routes"], NetworkRoute);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class TotpCodeResponse {
	    id: string;
	    code: string;
	    remainingSeconds: number;
	    period: number;
	
	    static createFrom(source: any = {}) {
	        return new TotpCodeResponse(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.code = source["code"];
	        this.remainingSeconds = source["remainingSeconds"];
	        this.period = source["period"];
	    }
	}
	export class TotpRecord {
	    id: string;
	    label: string;
	    issuer?: string;
	    secret: string;
	    algorithm?: string;
	    digits?: number;
	    period?: number;
	    hostId?: string;
	    createdAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new TotpRecord(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.issuer = source["issuer"];
	        this.secret = source["secret"];
	        this.algorithm = source["algorithm"];
	        this.digits = source["digits"];
	        this.period = source["period"];
	        this.hostId = source["hostId"];
	        this.createdAt = source["createdAt"];
	    }
	}
	export class TotpSummary {
	    id: string;
	    label: string;
	    issuer?: string;
	    algorithm: string;
	    digits: number;
	    period: number;
	    hostId?: string;
	    createdAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new TotpSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.issuer = source["issuer"];
	        this.algorithm = source["algorithm"];
	        this.digits = source["digits"];
	        this.period = source["period"];
	        this.hostId = source["hostId"];
	        this.createdAt = source["createdAt"];
	    }
	}
	export class TransferTask {
	    id: string;
	    sessionId: string;
	    direction: string;
	    localPath: string;
	    remotePath: string;
	    totalBytes: number;
	    transferredBytes: number;
	    speedBytesPerSec: number;
	    status: string;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new TransferTask(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.sessionId = source["sessionId"];
	        this.direction = source["direction"];
	        this.localPath = source["localPath"];
	        this.remotePath = source["remotePath"];
	        this.totalBytes = source["totalBytes"];
	        this.transferredBytes = source["transferredBytes"];
	        this.speedBytesPerSec = source["speedBytesPerSec"];
	        this.status = source["status"];
	        this.error = source["error"];
	    }
	}
	export class TwoStepSshPivotRequest {
	    relayHostId: string;
	    engagementId?: string;
	    mode: string;
	    bindAddress?: string;
	    localPort: number;
	    targetHost?: string;
	    targetPort?: number;
	    name?: string;
	    saveRule: boolean;
	
	    static createFrom(source: any = {}) {
	        return new TwoStepSshPivotRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.relayHostId = source["relayHostId"];
	        this.engagementId = source["engagementId"];
	        this.mode = source["mode"];
	        this.bindAddress = source["bindAddress"];
	        this.localPort = source["localPort"];
	        this.targetHost = source["targetHost"];
	        this.targetPort = source["targetPort"];
	        this.name = source["name"];
	        this.saveRule = source["saveRule"];
	    }
	}
	export class VaultConflictItem {
	    id: string;
	    type: string;
	    label: string;
	    localSummary: string;
	    remoteSummary: string;
	
	    static createFrom(source: any = {}) {
	        return new VaultConflictItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.type = source["type"];
	        this.label = source["label"];
	        this.localSummary = source["localSummary"];
	        this.remoteSummary = source["remoteSummary"];
	    }
	}
	export class VaultConflictReport {
	    hasConflicts: boolean;
	    conflicts: VaultConflictItem[];
	    autoMerged: number;
	
	    static createFrom(source: any = {}) {
	        return new VaultConflictReport(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hasConflicts = source["hasConflicts"];
	        this.conflicts = this.convertValues(source["conflicts"], VaultConflictItem);
	        this.autoMerged = source["autoMerged"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class WinrmProfileSummary {
	    id: string;
	    engagementId?: string;
	    hostId?: string;
	    name: string;
	    host: string;
	    port: number;
	    useTls: boolean;
	    insecureSkipVerify?: boolean;
	    authType: string;
	    domain?: string;
	    username?: string;
	    hasPassword: boolean;
	    hasNtHash: boolean;
	    identityId?: string;
	    credentialId?: string;
	    socksProxyAddr?: string;
	    timeoutSec?: number;
	    notes?: string;
	    createdAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new WinrmProfileSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.engagementId = source["engagementId"];
	        this.hostId = source["hostId"];
	        this.name = source["name"];
	        this.host = source["host"];
	        this.port = source["port"];
	        this.useTls = source["useTls"];
	        this.insecureSkipVerify = source["insecureSkipVerify"];
	        this.authType = source["authType"];
	        this.domain = source["domain"];
	        this.username = source["username"];
	        this.hasPassword = source["hasPassword"];
	        this.hasNtHash = source["hasNtHash"];
	        this.identityId = source["identityId"];
	        this.credentialId = source["credentialId"];
	        this.socksProxyAddr = source["socksProxyAddr"];
	        this.timeoutSec = source["timeoutSec"];
	        this.notes = source["notes"];
	        this.createdAt = source["createdAt"];
	    }
	}
	export class VaultSummary {
	    groups: GroupRecord[];
	    hosts: HostSummary[];
	    identities: IdentitySummary[];
	    keys: SshKeySummary[];
	    proxyProfiles: ProxyProfileSummary[];
	    snippets: Snippet[];
	    snippetChains: SnippetChain[];
	    totpRecords: TotpSummary[];
	    notes: NotePageSummary[];
	    listeners: ListenerProfile[];
	    winrmProfiles: WinrmProfileSummary[];
	
	    static createFrom(source: any = {}) {
	        return new VaultSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.groups = this.convertValues(source["groups"], GroupRecord);
	        this.hosts = this.convertValues(source["hosts"], HostSummary);
	        this.identities = this.convertValues(source["identities"], IdentitySummary);
	        this.keys = this.convertValues(source["keys"], SshKeySummary);
	        this.proxyProfiles = this.convertValues(source["proxyProfiles"], ProxyProfileSummary);
	        this.snippets = this.convertValues(source["snippets"], Snippet);
	        this.snippetChains = this.convertValues(source["snippetChains"], SnippetChain);
	        this.totpRecords = this.convertValues(source["totpRecords"], TotpSummary);
	        this.notes = this.convertValues(source["notes"], NotePageSummary);
	        this.listeners = this.convertValues(source["listeners"], ListenerProfile);
	        this.winrmProfiles = this.convertValues(source["winrmProfiles"], WinrmProfileSummary);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class VaultSyncInfo {
	    filePath: string;
	    fileSize: number;
	    lastModified: number;
	    status: string;
	    syncConflictFiles?: string[];
	    detectedConflict: boolean;
	    conflictCount: number;
	
	    static createFrom(source: any = {}) {
	        return new VaultSyncInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.filePath = source["filePath"];
	        this.fileSize = source["fileSize"];
	        this.lastModified = source["lastModified"];
	        this.status = source["status"];
	        this.syncConflictFiles = source["syncConflictFiles"];
	        this.detectedConflict = source["detectedConflict"];
	        this.conflictCount = source["conflictCount"];
	    }
	}
	export class WebReconCalibrationRule {
	    label: string;
	    kind: string;
	    statusCode?: number;
	    sizeBytes?: number;
	    sizeMinusInputLen?: number;
	    matchAdjustedSize?: boolean;
	    words?: number;
	    lines?: number;
	    dnsValues?: string[];
	
	    static createFrom(source: any = {}) {
	        return new WebReconCalibrationRule(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.label = source["label"];
	        this.kind = source["kind"];
	        this.statusCode = source["statusCode"];
	        this.sizeBytes = source["sizeBytes"];
	        this.sizeMinusInputLen = source["sizeMinusInputLen"];
	        this.matchAdjustedSize = source["matchAdjustedSize"];
	        this.words = source["words"];
	        this.lines = source["lines"];
	        this.dnsValues = source["dnsValues"];
	    }
	}
	export class WebReconFilter {
	    matchStatus?: number[];
	    filterStatus?: number[];
	    matchSizes?: number[];
	    filterSizes?: number[];
	    matchWords?: number[];
	    filterWords?: number[];
	    matchLines?: number[];
	    filterLines?: number[];
	    matchRegex?: string;
	    filterRegex?: string;
	
	    static createFrom(source: any = {}) {
	        return new WebReconFilter(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.matchStatus = source["matchStatus"];
	        this.filterStatus = source["filterStatus"];
	        this.matchSizes = source["matchSizes"];
	        this.filterSizes = source["filterSizes"];
	        this.matchWords = source["matchWords"];
	        this.filterWords = source["filterWords"];
	        this.matchLines = source["matchLines"];
	        this.filterLines = source["filterLines"];
	        this.matchRegex = source["matchRegex"];
	        this.filterRegex = source["filterRegex"];
	    }
	}
	export class WebReconFinding {
	    id: string;
	    scanId: string;
	    mode: string;
	    input: string;
	    target: string;
	    hostHeader?: string;
	    method?: string;
	    statusCode?: number;
	    status?: string;
	    sizeBytes?: number;
	    words?: number;
	    lines?: number;
	    contentType?: string;
	    redirectLocation?: string;
	    durationMs: number;
	    depth?: number;
	    dnsRecords?: string[];
	    headers?: Record<string, Array<string>>;
	    rawHeaders?: string;
	    bodyPreview?: string;
	    bodyTruncated?: boolean;
	    matchedAt: string;
	
	    static createFrom(source: any = {}) {
	        return new WebReconFinding(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.scanId = source["scanId"];
	        this.mode = source["mode"];
	        this.input = source["input"];
	        this.target = source["target"];
	        this.hostHeader = source["hostHeader"];
	        this.method = source["method"];
	        this.statusCode = source["statusCode"];
	        this.status = source["status"];
	        this.sizeBytes = source["sizeBytes"];
	        this.words = source["words"];
	        this.lines = source["lines"];
	        this.contentType = source["contentType"];
	        this.redirectLocation = source["redirectLocation"];
	        this.durationMs = source["durationMs"];
	        this.depth = source["depth"];
	        this.dnsRecords = source["dnsRecords"];
	        this.headers = source["headers"];
	        this.rawHeaders = source["rawHeaders"];
	        this.bodyPreview = source["bodyPreview"];
	        this.bodyTruncated = source["bodyTruncated"];
	        this.matchedAt = source["matchedAt"];
	    }
	}
	export class WebReconScanConfig {
	    scanId?: string;
	    mode: string;
	    engagementId?: string;
	    envId?: string;
	    target: string;
	    domain?: string;
	    method?: string;
	    headers?: ApiKeyValue[];
	    body?: string;
	    auth?: ApiAuthConfig;
	    variables?: ApiKeyValue[];
	    routeId?: string;
	    tlsSkipVerify?: boolean;
	    followRedirects?: boolean;
	    userAgent?: string;
	    dnsServer?: string;
	    wordlistSource: string;
	    wordlistId?: string;
	    wordlistPath?: string;
	    customWords?: string[];
	    extensions?: string[];
	    recursion?: boolean;
	    recursionDepth?: number;
	    autoCalibrate: boolean;
	    concurrency?: number;
	    ratePerSec?: number;
	    delayMs?: number;
	    timeoutSec?: number;
	    filter?: WebReconFilter;
	
	    static createFrom(source: any = {}) {
	        return new WebReconScanConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.scanId = source["scanId"];
	        this.mode = source["mode"];
	        this.engagementId = source["engagementId"];
	        this.envId = source["envId"];
	        this.target = source["target"];
	        this.domain = source["domain"];
	        this.method = source["method"];
	        this.headers = this.convertValues(source["headers"], ApiKeyValue);
	        this.body = source["body"];
	        this.auth = this.convertValues(source["auth"], ApiAuthConfig);
	        this.variables = this.convertValues(source["variables"], ApiKeyValue);
	        this.routeId = source["routeId"];
	        this.tlsSkipVerify = source["tlsSkipVerify"];
	        this.followRedirects = source["followRedirects"];
	        this.userAgent = source["userAgent"];
	        this.dnsServer = source["dnsServer"];
	        this.wordlistSource = source["wordlistSource"];
	        this.wordlistId = source["wordlistId"];
	        this.wordlistPath = source["wordlistPath"];
	        this.customWords = source["customWords"];
	        this.extensions = source["extensions"];
	        this.recursion = source["recursion"];
	        this.recursionDepth = source["recursionDepth"];
	        this.autoCalibrate = source["autoCalibrate"];
	        this.concurrency = source["concurrency"];
	        this.ratePerSec = source["ratePerSec"];
	        this.delayMs = source["delayMs"];
	        this.timeoutSec = source["timeoutSec"];
	        this.filter = this.convertValues(source["filter"], WebReconFilter);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class WebReconScanStatus {
	    scanId: string;
	    mode: string;
	    target: string;
	    domain?: string;
	    state: string;
	    routeUsed?: string;
	    wordlistLabel?: string;
	    totalTasks: number;
	    completed: number;
	    findingsCount: number;
	    filteredCount: number;
	    errorCount: number;
	    requestsPerSec: number;
	    currentDepth?: number;
	    queuedDirs?: number;
	    calibration?: WebReconCalibrationRule[];
	    lockoutWarning?: string;
	    startedAt?: string;
	    updatedAt?: string;
	    finishedAt?: string;
	    lastError?: string;
	
	    static createFrom(source: any = {}) {
	        return new WebReconScanStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.scanId = source["scanId"];
	        this.mode = source["mode"];
	        this.target = source["target"];
	        this.domain = source["domain"];
	        this.state = source["state"];
	        this.routeUsed = source["routeUsed"];
	        this.wordlistLabel = source["wordlistLabel"];
	        this.totalTasks = source["totalTasks"];
	        this.completed = source["completed"];
	        this.findingsCount = source["findingsCount"];
	        this.filteredCount = source["filteredCount"];
	        this.errorCount = source["errorCount"];
	        this.requestsPerSec = source["requestsPerSec"];
	        this.currentDepth = source["currentDepth"];
	        this.queuedDirs = source["queuedDirs"];
	        this.calibration = this.convertValues(source["calibration"], WebReconCalibrationRule);
	        this.lockoutWarning = source["lockoutWarning"];
	        this.startedAt = source["startedAt"];
	        this.updatedAt = source["updatedAt"];
	        this.finishedAt = source["finishedAt"];
	        this.lastError = source["lastError"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class WebReconScanSnapshot {
	    status: WebReconScanStatus;
	    config: WebReconScanConfig;
	    findings: WebReconFinding[];
	
	    static createFrom(source: any = {}) {
	        return new WebReconScanSnapshot(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.status = this.convertValues(source["status"], WebReconScanStatus);
	        this.config = this.convertValues(source["config"], WebReconScanConfig);
	        this.findings = this.convertValues(source["findings"], WebReconFinding);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class WebReconWordlistInfo {
	    id: string;
	    name: string;
	    category: string;
	    source: string;
	    path?: string;
	    description?: string;
	    entryCount: number;
	    sizeBytes?: number;
	
	    static createFrom(source: any = {}) {
	        return new WebReconWordlistInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.category = source["category"];
	        this.source = source["source"];
	        this.path = source["path"];
	        this.description = source["description"];
	        this.entryCount = source["entryCount"];
	        this.sizeBytes = source["sizeBytes"];
	    }
	}
	
	export class WebSpiderConfig {
	    crawlId?: string;
	    engagementId?: string;
	    envId?: string;
	    startUrl: string;
	    scope: string;
	    maxDepth: number;
	    maxPages: number;
	    concurrency: number;
	    delayMs?: number;
	    timeoutSec?: number;
	    minWordLen: number;
	    maxWordLen: number;
	    parseJs: boolean;
	    seedRobotsSitemap: boolean;
	    deriveUsernames: boolean;
	    tlsSkipVerify?: boolean;
	    routeId?: string;
	    userAgent?: string;
	    headers?: ApiKeyValue[];
	    auth?: ApiAuthConfig;
	    variables?: ApiKeyValue[];
	
	    static createFrom(source: any = {}) {
	        return new WebSpiderConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.crawlId = source["crawlId"];
	        this.engagementId = source["engagementId"];
	        this.envId = source["envId"];
	        this.startUrl = source["startUrl"];
	        this.scope = source["scope"];
	        this.maxDepth = source["maxDepth"];
	        this.maxPages = source["maxPages"];
	        this.concurrency = source["concurrency"];
	        this.delayMs = source["delayMs"];
	        this.timeoutSec = source["timeoutSec"];
	        this.minWordLen = source["minWordLen"];
	        this.maxWordLen = source["maxWordLen"];
	        this.parseJs = source["parseJs"];
	        this.seedRobotsSitemap = source["seedRobotsSitemap"];
	        this.deriveUsernames = source["deriveUsernames"];
	        this.tlsSkipVerify = source["tlsSkipVerify"];
	        this.routeId = source["routeId"];
	        this.userAgent = source["userAgent"];
	        this.headers = this.convertValues(source["headers"], ApiKeyValue);
	        this.auth = this.convertValues(source["auth"], ApiAuthConfig);
	        this.variables = this.convertValues(source["variables"], ApiKeyValue);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class WebSpiderSecretFinding {
	    kind: string;
	    rule: string;
	    value: string;
	    sourceUrl: string;
	
	    static createFrom(source: any = {}) {
	        return new WebSpiderSecretFinding(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.rule = source["rule"];
	        this.value = source["value"];
	        this.sourceUrl = source["sourceUrl"];
	    }
	}
	export class WebSpiderWordStat {
	    word: string;
	    count: number;
	
	    static createFrom(source: any = {}) {
	        return new WebSpiderWordStat(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.word = source["word"];
	        this.count = source["count"];
	    }
	}
	export class WebSpiderHarvest {
	    paths: string[];
	    words: WebSpiderWordStat[];
	    emails: string[];
	    usernames: string[];
	    params: string[];
	    subdomains: string[];
	    endpoints: string[];
	    secrets?: WebSpiderSecretFinding[];
	
	    static createFrom(source: any = {}) {
	        return new WebSpiderHarvest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.paths = source["paths"];
	        this.words = this.convertValues(source["words"], WebSpiderWordStat);
	        this.emails = source["emails"];
	        this.usernames = source["usernames"];
	        this.params = source["params"];
	        this.subdomains = source["subdomains"];
	        this.endpoints = source["endpoints"];
	        this.secrets = this.convertValues(source["secrets"], WebSpiderSecretFinding);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class WebSpiderPage {
	    url: string;
	    statusCode: number;
	    contentType?: string;
	    sizeBytes: number;
	    depth: number;
	    title?: string;
	    linksFound: number;
	    durationMs: number;
	    crawledAt: string;
	
	    static createFrom(source: any = {}) {
	        return new WebSpiderPage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.url = source["url"];
	        this.statusCode = source["statusCode"];
	        this.contentType = source["contentType"];
	        this.sizeBytes = source["sizeBytes"];
	        this.depth = source["depth"];
	        this.title = source["title"];
	        this.linksFound = source["linksFound"];
	        this.durationMs = source["durationMs"];
	        this.crawledAt = source["crawledAt"];
	    }
	}
	
	export class WebSpiderStatus {
	    crawlId: string;
	    startUrl: string;
	    scope: string;
	    state: string;
	    routeUsed?: string;
	    pagesCrawled: number;
	    pagesQueued: number;
	    maxPages: number;
	    currentDepth: number;
	    errorCount: number;
	    pathsCount: number;
	    wordsCount: number;
	    emailsCount: number;
	    usernamesCount: number;
	    paramsCount: number;
	    subdomainsCount: number;
	    endpointsCount: number;
	    secretsCount: number;
	    startedAt?: string;
	    updatedAt?: string;
	    finishedAt?: string;
	    lastError?: string;
	
	    static createFrom(source: any = {}) {
	        return new WebSpiderStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.crawlId = source["crawlId"];
	        this.startUrl = source["startUrl"];
	        this.scope = source["scope"];
	        this.state = source["state"];
	        this.routeUsed = source["routeUsed"];
	        this.pagesCrawled = source["pagesCrawled"];
	        this.pagesQueued = source["pagesQueued"];
	        this.maxPages = source["maxPages"];
	        this.currentDepth = source["currentDepth"];
	        this.errorCount = source["errorCount"];
	        this.pathsCount = source["pathsCount"];
	        this.wordsCount = source["wordsCount"];
	        this.emailsCount = source["emailsCount"];
	        this.usernamesCount = source["usernamesCount"];
	        this.paramsCount = source["paramsCount"];
	        this.subdomainsCount = source["subdomainsCount"];
	        this.endpointsCount = source["endpointsCount"];
	        this.secretsCount = source["secretsCount"];
	        this.startedAt = source["startedAt"];
	        this.updatedAt = source["updatedAt"];
	        this.finishedAt = source["finishedAt"];
	        this.lastError = source["lastError"];
	    }
	}
	export class WebSpiderSnapshot {
	    status: WebSpiderStatus;
	    config: WebSpiderConfig;
	    pages: WebSpiderPage[];
	    harvest: WebSpiderHarvest;
	
	    static createFrom(source: any = {}) {
	        return new WebSpiderSnapshot(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.status = this.convertValues(source["status"], WebSpiderStatus);
	        this.config = this.convertValues(source["config"], WebSpiderConfig);
	        this.pages = this.convertValues(source["pages"], WebSpiderPage);
	        this.harvest = this.convertValues(source["harvest"], WebSpiderHarvest);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class WiegandFrame {
	    bitLength: number;
	    format: string;
	    facilityCode: number;
	    cardNumber: number;
	    rawHex: string;
	    rawBits: string;
	    parityValid: boolean;
	    evenParityOk: boolean;
	    oddParityOk: boolean;
	    summary: string;
	
	    static createFrom(source: any = {}) {
	        return new WiegandFrame(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.bitLength = source["bitLength"];
	        this.format = source["format"];
	        this.facilityCode = source["facilityCode"];
	        this.cardNumber = source["cardNumber"];
	        this.rawHex = source["rawHex"];
	        this.rawBits = source["rawBits"];
	        this.parityValid = source["parityValid"];
	        this.evenParityOk = source["evenParityOk"];
	        this.oddParityOk = source["oddParityOk"];
	        this.summary = source["summary"];
	    }
	}
	export class WiegandTxRequest {
	    bitLength: number;
	    facilityCode: number;
	    cardNumber: number;
	    rawBits?: string;
	    pulseUs: number;
	    intervalUs: number;
	
	    static createFrom(source: any = {}) {
	        return new WiegandTxRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.bitLength = source["bitLength"];
	        this.facilityCode = source["facilityCode"];
	        this.cardNumber = source["cardNumber"];
	        this.rawBits = source["rawBits"];
	        this.pulseUs = source["pulseUs"];
	        this.intervalUs = source["intervalUs"];
	    }
	}
	export class WifiAccessPoint {
	    bssid: string;
	    ssid: string;
	    hidden: boolean;
	    channel: number;
	    band: string;
	    freqMHz: number;
	    rssi: number;
	    security: string;
	    pmf: string;
	    wpsEnabled: boolean;
	    riskLevel: string;
	    auditNotes?: string[];
	    source?: string;
	
	    static createFrom(source: any = {}) {
	        return new WifiAccessPoint(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.bssid = source["bssid"];
	        this.ssid = source["ssid"];
	        this.hidden = source["hidden"];
	        this.channel = source["channel"];
	        this.band = source["band"];
	        this.freqMHz = source["freqMHz"];
	        this.rssi = source["rssi"];
	        this.security = source["security"];
	        this.pmf = source["pmf"];
	        this.wpsEnabled = source["wpsEnabled"];
	        this.riskLevel = source["riskLevel"];
	        this.auditNotes = source["auditNotes"];
	        this.source = source["source"];
	    }
	}
	export class WifiAuditSummary {
	    scannedAt: string;
	    source: string;
	    interface?: string;
	    totalAps: number;
	    band24Count: number;
	    band5Count: number;
	    weakSecurityCount: number;
	    pmfProtectedCount: number;
	    accessPoints: WifiAccessPoint[];
	
	    static createFrom(source: any = {}) {
	        return new WifiAuditSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.scannedAt = source["scannedAt"];
	        this.source = source["source"];
	        this.interface = source["interface"];
	        this.totalAps = source["totalAps"];
	        this.band24Count = source["band24Count"];
	        this.band5Count = source["band5Count"];
	        this.weakSecurityCount = source["weakSecurityCount"];
	        this.pmfProtectedCount = source["pmfProtectedCount"];
	        this.accessPoints = this.convertValues(source["accessPoints"], WifiAccessPoint);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class WifiDeauthRequest {
	    bssid: string;
	    clientMac?: string;
	    channel: number;
	    count: number;
	    reasonCode?: number;
	    confirmDeauth: boolean;
	
	    static createFrom(source: any = {}) {
	        return new WifiDeauthRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.bssid = source["bssid"];
	        this.clientMac = source["clientMac"];
	        this.channel = source["channel"];
	        this.count = source["count"];
	        this.reasonCode = source["reasonCode"];
	        this.confirmDeauth = source["confirmDeauth"];
	    }
	}
	export class WifiDeauthResult {
	    bssid: string;
	    clientMac: string;
	    channel: number;
	    reasonCode: number;
	    framesSent: number;
	    broadcast: boolean;
	    executedAt: string;
	    source: string;
	
	    static createFrom(source: any = {}) {
	        return new WifiDeauthResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.bssid = source["bssid"];
	        this.clientMac = source["clientMac"];
	        this.channel = source["channel"];
	        this.reasonCode = source["reasonCode"];
	        this.framesSent = source["framesSent"];
	        this.broadcast = source["broadcast"];
	        this.executedAt = source["executedAt"];
	        this.source = source["source"];
	    }
	}
	export class WinrmConnectRequest {
	    profileId?: string;
	    hostId?: string;
	    engagementId?: string;
	    name?: string;
	    host: string;
	    port?: number;
	    useTls: boolean;
	    insecureSkipVerify?: boolean;
	    authType: string;
	    domain?: string;
	    username?: string;
	    password?: string;
	    ntHash?: string;
	    identityId?: string;
	    credentialId?: string;
	    socksProxyAddr?: string;
	    timeoutSec?: number;
	
	    static createFrom(source: any = {}) {
	        return new WinrmConnectRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.profileId = source["profileId"];
	        this.hostId = source["hostId"];
	        this.engagementId = source["engagementId"];
	        this.name = source["name"];
	        this.host = source["host"];
	        this.port = source["port"];
	        this.useTls = source["useTls"];
	        this.insecureSkipVerify = source["insecureSkipVerify"];
	        this.authType = source["authType"];
	        this.domain = source["domain"];
	        this.username = source["username"];
	        this.password = source["password"];
	        this.ntHash = source["ntHash"];
	        this.identityId = source["identityId"];
	        this.credentialId = source["credentialId"];
	        this.socksProxyAddr = source["socksProxyAddr"];
	        this.timeoutSec = source["timeoutSec"];
	    }
	}
	export class WinrmExecResult {
	    sessionId: string;
	    shellId?: string;
	    command: string;
	    stdout: string;
	    stderr: string;
	    exitCode: number;
	    durationMs: number;
	
	    static createFrom(source: any = {}) {
	        return new WinrmExecResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.shellId = source["shellId"];
	        this.command = source["command"];
	        this.stdout = source["stdout"];
	        this.stderr = source["stderr"];
	        this.exitCode = source["exitCode"];
	        this.durationMs = source["durationMs"];
	    }
	}
	
	
	export class WinrmSessionInfo {
	    sessionId: string;
	    profileId?: string;
	    hostId?: string;
	    name: string;
	    host: string;
	    port: number;
	    useTls: boolean;
	    authType: string;
	    domain?: string;
	    username: string;
	    shellId?: string;
	    currentDir?: string;
	    status: string;
	    backendMode: string;
	    socksProxy?: string;
	    opsecWarnings?: string[];
	    connectedAt: string;
	    commandCount: number;
	    errorMsg?: string;
	
	    static createFrom(source: any = {}) {
	        return new WinrmSessionInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.profileId = source["profileId"];
	        this.hostId = source["hostId"];
	        this.name = source["name"];
	        this.host = source["host"];
	        this.port = source["port"];
	        this.useTls = source["useTls"];
	        this.authType = source["authType"];
	        this.domain = source["domain"];
	        this.username = source["username"];
	        this.shellId = source["shellId"];
	        this.currentDir = source["currentDir"];
	        this.status = source["status"];
	        this.backendMode = source["backendMode"];
	        this.socksProxy = source["socksProxy"];
	        this.opsecWarnings = source["opsecWarnings"];
	        this.connectedAt = source["connectedAt"];
	        this.commandCount = source["commandCount"];
	        this.errorMsg = source["errorMsg"];
	    }
	}
	export class WinrmToolStatus {
	    tool: string;
	    found: boolean;
	    path?: string;
	
	    static createFrom(source: any = {}) {
	        return new WinrmToolStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.tool = source["tool"];
	        this.found = source["found"];
	        this.path = source["path"];
	    }
	}
	export class WinrmTransferResult {
	    sessionId: string;
	    direction: string;
	    localPath: string;
	    remotePath: string;
	    bytes: number;
	    sha256?: string;
	    durationMs: number;
	
	    static createFrom(source: any = {}) {
	        return new WinrmTransferResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.direction = source["direction"];
	        this.localPath = source["localPath"];
	        this.remotePath = source["remotePath"];
	        this.bytes = source["bytes"];
	        this.sha256 = source["sha256"];
	        this.durationMs = source["durationMs"];
	    }
	}
	export class WirelessHostStatus {
	    linuxHost: boolean;
	    iwFound: boolean;
	    bluetoothctlFound: boolean;
	    wirelessInterfaces: string[];
	    bluetoothAdapters: string[];
	    setupHint: string;
	
	    static createFrom(source: any = {}) {
	        return new WirelessHostStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.linuxHost = source["linuxHost"];
	        this.iwFound = source["iwFound"];
	        this.bluetoothctlFound = source["bluetoothctlFound"];
	        this.wirelessInterfaces = source["wirelessInterfaces"];
	        this.bluetoothAdapters = source["bluetoothAdapters"];
	        this.setupHint = source["setupHint"];
	    }
	}
	
	export class WorkspaceState {
	    version: number;
	    activeTabId: string;
	    tabs: TabItem[];
	    autoRestore: boolean;
	    // Go type: time
	    savedAt: any;
	
	    static createFrom(source: any = {}) {
	        return new WorkspaceState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.version = source["version"];
	        this.activeTabId = source["activeTabId"];
	        this.tabs = this.convertValues(source["tabs"], TabItem);
	        this.autoRestore = source["autoRestore"];
	        this.savedAt = this.convertValues(source["savedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ZigbeeChannelReport {
	    channel: number;
	    freqMHz: number;
	    energyDbm: number;
	    panIds?: string[];
	    beaconCount: number;
	    protocolHint: string;
	
	    static createFrom(source: any = {}) {
	        return new ZigbeeChannelReport(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.channel = source["channel"];
	        this.freqMHz = source["freqMHz"];
	        this.energyDbm = source["energyDbm"];
	        this.panIds = source["panIds"];
	        this.beaconCount = source["beaconCount"];
	        this.protocolHint = source["protocolHint"];
	    }
	}
	export class ZigbeeScanResult {
	    boardId?: string;
	    scannedAt: string;
	    channels: ZigbeeChannelReport[];
	    totalBeacons: number;
	
	    static createFrom(source: any = {}) {
	        return new ZigbeeScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.boardId = source["boardId"];
	        this.scannedAt = source["scannedAt"];
	        this.channels = this.convertValues(source["channels"], ZigbeeChannelReport);
	        this.totalBeacons = source["totalBeacons"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

