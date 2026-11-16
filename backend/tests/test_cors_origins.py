from app.config import Settings


def make(**env):
    return Settings(ENVIRONMENT="development", **env)


def test_listed_origins_are_normalised_and_include_the_app():
    s = make(CORS_ORIGINS=" https://App.HelloTable.in/ , https://hellotable.in/menu,https://hellotable.in",
             PUBLIC_APP_URL="https://app.hellotable.in/")
    # Trailing slashes and paths would never match the Origin header a browser sends.
    assert s.cors_origin_list == ["https://app.hellotable.in", "https://hellotable.in"]


def test_the_public_app_is_always_allowed_when_origins_are_listed():
    s = make(CORS_ORIGINS="https://old-site.vercel.app", PUBLIC_APP_URL="https://app.hellotable.in")
    assert s.cors_origin_list == ["https://old-site.vercel.app", "https://app.hellotable.in"]


def test_wildcard_and_empty_are_left_alone_for_development():
    assert make(CORS_ORIGINS="*", PUBLIC_APP_URL="https://app.hellotable.in").cors_origin_list == ["*"]
    assert make(CORS_ORIGINS="", PUBLIC_APP_URL="https://app.hellotable.in").cors_origin_list == []


def test_production_never_adds_localhost_from_the_default_app_url():
    s = Settings(ENVIRONMENT="production", SECRET_KEY="x" * 40, CORS_ORIGINS="https://a.com")
    assert s.cors_origin_list == ["https://a.com"]
    s = Settings(ENVIRONMENT="production", SECRET_KEY="x" * 40, CORS_ORIGINS="https://a.com", PUBLIC_APP_URL="https://app.hellotable.in")
    assert s.cors_origin_list == ["https://a.com", "https://app.hellotable.in"]


def test_quotes_pasted_around_the_value_are_ignored():
    s = make(CORS_ORIGINS="\"https://app.hellotable.in\",'https://hellotable.in/'", PUBLIC_APP_URL="'https://app.hellotable.in'")
    assert s.cors_origin_list == ["https://app.hellotable.in", "https://hellotable.in"]
