use chrono::{SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const SCHEMA_VERSION: &str = "1.0.0";

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct EnvelopeMeta {
    pub request_id: String,
    pub timestamp: String,
    pub schema_version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auth_mode: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct RequestEnvelope {
    pub meta: EnvelopeMeta,
    pub action: String,
    #[serde(default)]
    pub payload: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<Value>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResponseMeta {
    pub request_id: String,
    pub timestamp: String,
    pub schema_version: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ErrorBody {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<Value>,
    pub retryable: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResponseEnvelope<T> {
    pub meta: ResponseMeta,
    pub data: Option<T>,
    pub error: Option<ErrorBody>,
}

impl RequestEnvelope {
    pub fn response_meta(&self) -> ResponseMeta {
        ResponseMeta {
            request_id: self.meta.request_id.clone(),
            timestamp: now_timestamp(),
            schema_version: SCHEMA_VERSION.to_string(),
        }
    }
}

pub fn success(request: &RequestEnvelope, data: Value) -> ResponseEnvelope<Value> {
    ResponseEnvelope {
        meta: request.response_meta(),
        data: Some(data),
        error: None,
    }
}

pub fn failure(
    request: &RequestEnvelope,
    code: &str,
    message: impl Into<String>,
    details: Option<Value>,
    retryable: bool,
) -> ResponseEnvelope<Value> {
    ResponseEnvelope {
        meta: request.response_meta(),
        data: None,
        error: Some(ErrorBody {
            code: code.to_string(),
            message: message.into(),
            details,
            retryable,
        }),
    }
}

pub fn now_timestamp() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true)
}
