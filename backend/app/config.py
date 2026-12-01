from typing import Any, List, Optional, Tuple
from urllib.parse import urlsplit
from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

INSECURE_DEFAULT_SECRET = "dev-secret-key-change-in-production-cafe-ai-waiter-32chars-min"


def _parse_bool(v: Any, default: bool = False) -> bool:
    if isinstance(v, bool):
        return v
    if isinstance(v, str):
        val = v.strip().lower()
        if val in ("true", "1", "yes", "debug", "dev", "development"):
            return True
        if val in ("false", "0", "no", "release", "prod", "production"):
            return False
    return default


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
        return _parse_bool(v)

    @field_validator("REDIS_ENABLED", mode="before")
    @classmethod
    def parse_redis_bool(cls, v: Any) -> bool:
        return _parse_bool(v)

    # Security & Tokens
    SECRET_KEY: str = Field(default=INSECURE_DEFAULT_SECRET, description="JWT & session secret key")
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 12  # 12 hours
    CUSTOMER_SESSION_EXPIRE_MINUTES: int = 60 * 4  # 4 hours
    WS_TICKET_EXPIRE_SECONDS: int = 60

    # CORS: comma separated origins, or "*" (development only)
    CORS_ORIGINS: str = "*"

    # Platform super admin bootstrap. In production both must be provided to seed one.
    ADMIN_SEED_EMAIL: Optional[str] = None
    ADMIN_SEED_PASSWORD: Optional[str] = None
    ADMIN_SEED_NAME: str = "Platform Super Admin"

    # Error tracking with Sentry (optional; errors are also grouped on the admin Platform Health page).
    SENTRY_DSN: Optional[str] = None

    # Subscription billing (Razorpay Subscriptions). Empty keys = online billing switched off.
    RAZORPAY_KEY_ID: str = ""
    RAZORPAY_KEY_SECRET: str = ""
    RAZORPAY_WEBHOOK_SECRET: str = ""

    # Staff phone alerts (Web Push). Leave the key empty and one is made and stored on first use.
    VAPID_PRIVATE_KEY: str = ""
    VAPID_SUBJECT: str = "mailto:alerts@example.com"

    # Public diner app base URL used when generating table QR links
    PUBLIC_APP_URL: str = "http://localhost:3000"

    # Abuse protection (requests per window, per client)
    RATE_LIMIT_ENABLED: bool = True
    RATE_LIMIT_LOGIN_PER_MINUTE: int = 10
    RATE_LIMIT_REGISTER_PER_HOUR: int = 10
    RATE_LIMIT_PUBLIC_WRITE_PER_MINUTE: int = 30
    # Diner visit tracking for the Growth funnel. Generous: many guests share a restaurant's Wi-Fi IP.
    RATE_LIMIT_PUBLIC_EVENTS_PER_MINUTE: int = 240
    # Menu photo imports per restaurant per hour (each one is a paid AI vision request).
    RATE_LIMIT_MENU_IMPORT_PER_HOUR: int = 20

    @field_validator("RATE_LIMIT_ENABLED", mode="before")
    @classmethod
    def parse_rate_limit_bool(cls, v: Any) -> bool:
        return _parse_bool(v, default=True)

    # MongoDB
    MONGODB_URI: str = "mongodb://localhost:27017"
    MONGODB_DB_NAME: str = "Waiter"

    # Loyalty (M8): approved WhatsApp templates for the guest's sign-in code ({{1}} code) and the points-lapsing reminder
    # ({{1}} restaurant, {{2}} points, {{3}} their value).
    WHATSAPP_OTP_TEMPLATE: str = "loyalty_otp"
    WHATSAPP_LOYALTY_TEMPLATE: str = "loyalty_points_expiring"
    # Reservations (M9): booking confirmed and reminder ({{1}} restaurant, {{2}} date and time, {{3}} guests, {{4}} link),
    # and the waitlist's "your table is ready" ({{1}} name, {{2}} restaurant).
    WHATSAPP_BOOKING_TEMPLATE: str = "table_booking_confirmed"
    WHATSAPP_BOOKING_REMINDER_TEMPLATE: str = "table_booking_reminder"
    WHATSAPP_WAITLIST_TEMPLATE: str = "waitlist_table_ready"
    # Add-ons: "your order is ready" for pickup orders ({{1}} restaurant, {{2}} token).
    WHATSAPP_ORDER_READY_TEMPLATE: str = "order_ready_pickup"
    # Kitchen events (order placed, status changed, payment approved) are saved inside the order write and published
    # from there, so a crash between saving and publishing can no longer lose a KOT. False = publish directly (old way).
    ORDER_OUTBOX_ENABLED: bool = True

    # Background loops (sweepers, schedulers, outbox relay): "all" runs them in this process (each holds a lease, so one
    # server runs each); "none" leaves them to a worker process (python -m app.worker). See app/background.py.
    RUN_BACKGROUND: str = "all"

    @field_validator("RUN_BACKGROUND")
    @classmethod
    def check_run_background(cls, v: str) -> str:
        v = str(v).strip().lower()
        if v not in ("all", "none"):
            raise ValueError("RUN_BACKGROUND must be 'all' or 'none'")
        return v

    # Multi-document transactions (app/core/tx.py). Off until production's MongoDB is confirmed to be a replica set.
    TRANSACTIONS_ENABLED: bool = False
    # Job queue (app/core/jobs.py): workers per process running background work, and whether phone alerts go
    # through it (False = the old fire-and-forget sending).
    JOB_WORKERS: int = 4
    JOBS_PUSH_ENABLED: bool = True

    # Redis (Optional in local dev / fallback)
    REDIS_URL: Optional[str] = "redis://localhost:6379/0"
    REDIS_ENABLED: bool = False

    # AI Provider Settings (OpenAI-compatible endpoint)
    AI_BASE_URL: Optional[str] = "https://generativelanguage.googleapis.com/v1beta/openai/"
    AI_API_KEY: Optional[str] = None
    AI_MODEL: str = "gemini-2.5-flash"
    # Tried in order when the main model is overloaded, slow or down. Comma-separated; they use the main
    # key and endpoint unless AI_FALLBACK_API_KEY / AI_FALLBACK_BASE_URL point at another provider.
    AI_FALLBACK_BASE_URL: Optional[str] = None
    AI_FALLBACK_API_KEY: Optional[str] = None
    AI_FALLBACK_MODEL: Optional[str] = "gemini-2.5-flash,gemini-2.5-flash-lite"
    # How long a model "thinks" before it replies. The waiter's replies are short, so thinking mostly adds delay.
    # "auto" turns it down on Gemini (minimal on Gemini 3, off on 2.5 Flash); "off" keeps each model's default;
    # or force one of none / minimal / low / medium / high.
    AI_REASONING_EFFORT: str = "auto"
    # Menu import: AI photos for imported dishes and categories (Gemini image model; needs a paid Google AI plan).
    AI_IMAGE_MODEL: str = "gemini-2.5-flash-image"
    MENU_IMPORT_IMAGES_ENABLED: bool = True
    MENU_IMPORT_IMAGE_CONCURRENCY: int = 6
    MENU_IMPORT_MAX_IMAGES: int = 120

    # Storage (Cloudflare R2)
    R2_ENDPOINT_URL: Optional[str] = None
    R2_ACCESS_KEY_ID: Optional[str] = None
    R2_SECRET_ACCESS_KEY: Optional[str] = None
    R2_PRIVATE_BUCKET: str = "cafe-private-uploads"
    R2_PUBLIC_BUCKET: str = "ai-waiter"
    R2_PUBLIC_URL_BASE: Optional[str] = "https://pub-fab02d0964364f28ab425cc14097206b.r2.dev"

    # WhatsApp Cloud API (Meta) for the owner's daily summary. Business-started messages must use a template
    # that Meta has approved; see .env.example for the template body this sends.
    WHATSAPP_TOKEN: Optional[str] = None
    WHATSAPP_PHONE_NUMBER_ID: Optional[str] = None
    WHATSAPP_BRIEF_TEMPLATE: str = "daily_brief"
    WHATSAPP_TEMPLATE_LANG: str = "en"
    WHATSAPP_API_VERSION: str = "v21.0"
    # Announcements to restaurants: an approved template with two text values ({{1}} title, {{2}} message).
    WHATSAPP_ANNOUNCE_TEMPLATE: str = "platform_announcement"
    # Restaurant offers to guests who opted in (marketing category), five text values: {{1}} guest's name,
    # {{2}} restaurant, {{3}} the offer, {{4}} promo code, {{5}} link to the menu. See .env.example.
    WHATSAPP_MARKETING_TEMPLATE: str = "restaurant_offer"
    # Webhook from Meta (delivery/read receipts and "STOP" replies): the verify token you type in the Meta app,
    # and the app secret that signs each delivery (requests without a valid signature are refused when set).
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: Optional[str] = None
    WHATSAPP_APP_SECRET: Optional[str] = None
    CAMPAIGN_DISPATCHER_ENABLED: bool = True
    DAILY_BRIEF_SCHEDULER_ENABLED: bool = True

    # Email (any SMTP service: Gmail/Workspace, Zoho, Amazon SES, Brevo, Mailgun...). Empty host = email off.
    SMTP_HOST: Optional[str] = None
    SMTP_PORT: int = 587
    SMTP_USER: Optional[str] = None
    SMTP_PASSWORD: Optional[str] = None
    SMTP_FROM: Optional[str] = None  # e.g. "HelloTable <hello@yourdomain.com>"
    SMTP_SSL: bool = False  # True for port 465 (SSL); otherwise STARTTLS is used

    @property
    def email_configured(self) -> bool:
        return bool((self.SMTP_HOST or "").strip() and (self.SMTP_FROM or self.SMTP_USER or "").strip())

    @property
    def whatsapp_configured(self) -> bool:
        return bool((self.WHATSAPP_TOKEN or "").strip() and (self.WHATSAPP_PHONE_NUMBER_ID or "").strip())

    @property
    def ai_configured(self) -> bool:
        """The AI waiter needs a provider key; without one every chat turn would fail upstream."""
        return bool((self.AI_API_KEY or "").strip() or (self.AI_FALLBACK_API_KEY or "").strip())

    def ai_providers(self) -> List[Tuple[str, str, str]]:
        """(base_url, api_key, model) to try in order: the main model, then each distinct fallback model."""
        providers: List[Tuple[str, str, str]] = []
        if (self.AI_API_KEY or "").strip():
            providers.append((self.AI_BASE_URL, self.AI_API_KEY, self.AI_MODEL))
        own_key = (self.AI_FALLBACK_API_KEY or "").strip()
        key = own_key or (self.AI_API_KEY or "").strip()
        base = (self.AI_FALLBACK_BASE_URL or self.AI_BASE_URL) if own_key else self.AI_BASE_URL
        # Left blank (as in a copied .env.example), the default backups apply.
        fallbacks = (self.AI_FALLBACK_MODEL or "").strip() or Settings.model_fields["AI_FALLBACK_MODEL"].default
        for model in (m.strip() for m in fallbacks.split(",")):
            if key and model and all(p[2] != model or p[0] != base for p in providers):
                providers.append((base, key, model))
        return providers

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.strip().lower() in ("production", "prod")

    @property
    def cors_origin_list(self) -> List[str]:
        """
        Browser origins allowed to call the API. Each entry is reduced to scheme://host[:port], because browsers
        send exactly that: "https://app.example.com/" (trailing slash) would otherwise never match and every
        request from the site would fail CORS. When origins are listed, the app's own origin (PUBLIC_APP_URL,
        where the table QR codes point) is always included, so the live app can never be locked out of its API.
        """
        origins: List[str] = []
        for raw in self.CORS_ORIGINS.split(","):
            origin = _origin(raw)
            if origin and origin not in origins:
                origins.append(origin)
        if origins and "*" not in origins:
            app_origin = _origin(self.PUBLIC_APP_URL)
            # A production server never opens itself to localhost (PUBLIC_APP_URL's built-in default).
            local = urlsplit(app_origin).hostname in ("localhost", "127.0.0.1") if app_origin else True
            if app_origin and app_origin not in origins and not (local and self.is_production):
                origins.append(app_origin)
        return origins

    @model_validator(mode="after")
    def enforce_production_safety(self) -> "Settings":
        if not self.is_production:
            return self
        problems = []
        if self.SECRET_KEY == INSECURE_DEFAULT_SECRET:
            problems.append("SECRET_KEY is still the built-in insecure default; set a unique random value of at least 32 characters")
        elif len(self.SECRET_KEY) < 32:
            problems.append(f"SECRET_KEY is only {len(self.SECRET_KEY)} characters; use a unique random value of at least 32")
        if "*" in self.cors_origin_list:
            problems.append("CORS_ORIGINS must list explicit origins (no '*')")
        if problems:
            raise ValueError("Unsafe production configuration: " + "; ".join(problems))
        return self


def _origin(value: Optional[str]) -> str:
    """'https://App.Example.com/path/' -> 'https://app.example.com'; '*' stays '*'; blanks become ''."""
    # Dashboards often get the value pasted with quotes ("https://app.example.com"): they are not part of it.
    value = (value or "").strip().strip("\"'").strip()
    if not value or value == "*":
        return value
    parts = urlsplit(value)
    if parts.scheme and parts.netloc:
        return f"{parts.scheme.lower()}://{parts.netloc.lower()}"
    return value.rstrip("/")


settings = Settings()
