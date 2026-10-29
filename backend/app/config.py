from typing import Optional, Any
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "backend/.env"),
        env_file_encoding="utf-8",
        extra="ignore"
    )

    # Environment & Server
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    PORT: int = 8000
    HOST: str = "0.0.0.0"

    @field_validator("DEBUG", mode="before")
    @classmethod
    def parse_debug_bool(cls, v: Any) -> bool:
        if isinstance(v, bool):
            return v
        if isinstance(v, str):
            val = v.strip().lower()
            if val in ("true", "1", "yes", "debug", "dev", "development"):
                return True
            if val in ("false", "0", "no", "release", "prod", "production"):
                return False
        return False

    @field_validator("REDIS_ENABLED", mode="before")
    @classmethod
    def parse_redis_bool(cls, v: Any) -> bool:
        if isinstance(v, bool):
            return v
        if isinstance(v, str):
            val = v.strip().lower()
            return val in ("true", "1", "yes")
        return False

    # Security & Tokens
    SECRET_KEY: str = Field(default="dev-secret-key-change-in-production-cafe-ai-waiter-32chars-min", description="JWT & session secret key")
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 12  # 12 hours
    CUSTOMER_SESSION_EXPIRE_MINUTES: int = 60 * 4  # 4 hours
    WS_TICKET_EXPIRE_SECONDS: int = 60

    # MongoDB
    MONGODB_URI: str = "mongodb://localhost:27017"
    MONGODB_DB_NAME: str = "Waiter"

    # Redis (Optional in local dev / fallback)
    REDIS_URL: Optional[str] = "redis://localhost:6379/0"
    REDIS_ENABLED: bool = False

    # AI Provider Settings (OpenAI-compatible endpoint)
    AI_BASE_URL: Optional[str] = "https://generativelanguage.googleapis.com/v1beta/openai/"
    AI_API_KEY: Optional[str] = None
    AI_MODEL: str = "gemini-2.0-flash"
    AI_FALLBACK_BASE_URL: Optional[str] = None
    AI_FALLBACK_API_KEY: Optional[str] = None
    AI_FALLBACK_MODEL: Optional[str] = None

    # Storage (Cloudflare R2)
    R2_ENDPOINT_URL: Optional[str] = None
    R2_ACCESS_KEY_ID: Optional[str] = None
    R2_SECRET_ACCESS_KEY: Optional[str] = None
    R2_PRIVATE_BUCKET: str = "cafe-private-uploads"
    R2_PUBLIC_BUCKET: str = "cafe-public-assets"
    R2_PUBLIC_URL_BASE: Optional[str] = None


settings = Settings()
