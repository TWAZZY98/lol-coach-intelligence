from pathlib import Path

from pydantic import AliasChoices, Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Read from environment variables or .env. Secrets never leave the backend."""

    model_config = SettingsConfigDict(env_file=(BACKEND_DIR.parent / ".env", BACKEND_DIR / ".env"),
                                      env_prefix="LCI_", extra="ignore")

    database_url: str = f"sqlite:///{BACKEND_DIR / 'lci.db'}"
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    ddragon_url: str = "https://ddragon.leagueoflegends.com"
    sync_champions_on_start: bool = True
    load_sample_on_start: bool = True
    riot_api_key: SecretStr | None = None
    # Clone of the hackathon GRID data. By default it is looked for next to this project.
    grid_data_dir: Path | None = Field(None, validation_alias=AliasChoices("LCI_GRID_DATA_DIR", "STL_DATA_DIR"))
    anthropic_api_key: SecretStr | None = None
    llm_model: str = "claude-sonnet-5-6"
    # For a copy that anyone can open: sample teams only, and no imports.
    public_demo: bool = False
    static_dir: Path | None = None  # built frontend, served by the API in the container

    @field_validator("grid_data_dir", mode="before")
    @classmethod
    def _blank_is_unset(cls, value):
        return value or None

    @field_validator("database_url")
    @classmethod
    def _psycopg3(cls, url: str) -> str:
        """Hosting providers hand out postgres:// URLs; SQLAlchemy needs the driver named."""
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url.removeprefix(prefix)
        return url


settings = Settings()
