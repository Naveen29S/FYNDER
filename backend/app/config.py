from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ENVIRONMENT: str = "sandbox"
    LOG_LEVEL: str = "INFO"

    DATABASE_URL: str = "sqlite:///./fynder.db"
    REDIS_URL: str = ""

    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.0-flash"
    GOOGLE_MAPS_API_KEY: str = ""

    CEIR_API_URL: str = ""

    POLYGON_AMOY_RPC_URL: str = ""
    FYNDER_ESCROW_CONTRACT_ADDRESS: str = ""
    DEPLOYER_PRIVATE_KEY: str = ""
    PLATFORM_WALLET_ADDRESS: str = "0x000000000000000000000000000000000000dEaD"
    INR_PER_MATIC: float = 65.0
    AUTO_REFUND_WINDOW_DAYS: int = 14

    GATEWAY_API_SECRET: str = "fynder-dev-gateway-secret-change-in-prod"
    JWT_SIGNING_KEY: str = "fynder-dev-jwt-key-change-in-prod"

    REQUEST_TIMEOUT_SECONDS: float = 8.0
    UPSTREAM_TIMEOUT_SECONDS: float = 4.0
    RATE_LIMIT_RPM: int = 100
    CLAIMS_RATE_LIMIT_RPM: int = 10
    CB_FAILURE_THRESHOLD: int = 3
    CB_RECOVERY_SECONDS: float = 30.0

    SERVICE_NAME: str = "api-node"
    SERVICE_PORT: int = 8000
    SERVICE_HEARTBEAT_TTL_SECONDS: int = 15
    CRON_INTERVAL_SECONDS: float = 60.0
    CACHE_MAX_ITEMS: int = 512
    UPLOADS_DIR: str = "uploads"
    SEED_ON_STARTUP: bool = True
    ENABLE_DEMO_SEED: bool = True
    APP_ENV: str = "development"
    STORAGE_BACKEND: str = "local"
    JWT_EXPIRE_MINUTES: int = 1440

    FIREBASE_PROJECT_ID: str = ""
    FIREBASE_SERVICE_ACCOUNT_JSON: str = ""

    @property
    def ai_mode(self) -> str:
        return "live" if self.GEMINI_API_KEY.strip() else "sandbox"

    @property
    def web3_mode(self) -> str:
        if (
            self.POLYGON_AMOY_RPC_URL.strip()
            and self.FYNDER_ESCROW_CONTRACT_ADDRESS.strip()
            and self.DEPLOYER_PRIVATE_KEY.strip()
        ):
            return "live"
        return "sandbox"

    @property
    def redis_configured(self) -> bool:
        return bool(self.REDIS_URL.strip())

    @property
    def uploads_path(self) -> Path:
        return Path(self.UPLOADS_DIR)

    @property
    def blurred_path(self) -> Path:
        return self.uploads_path / "blurred"

    @property
    def private_path(self) -> Path:
        return self.uploads_path / "private"


@lru_cache
def get_settings() -> Settings:
    return Settings()
