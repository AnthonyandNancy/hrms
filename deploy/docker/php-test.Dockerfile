# PHP 8.4 CLI runner for the isolated MySQL 8.4 acceptance database.
#
# Composer dev dependencies are installed from the committed lock file. This is
# intentionally not a production image and must not be used by the application
# stack.
FROM composer:2 AS vendor

WORKDIR /app/backend
COPY backend/composer.json backend/composer.lock ./
# Development dependencies such as PHPUnit and Laravel test tooling are
# intentionally included. --no-scripts keeps the vendor stage independent of
# application bootstrap; the runtime copies the complete backend source before
# tests execute.
RUN composer install \
    --dev \
    --no-interaction \
    --no-progress \
    --prefer-dist \
    --optimize-autoloader \
    --no-scripts

FROM php:8.4-cli-bookworm

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libicu-dev \
        libonig-dev \
        libsqlite3-dev \
        libzip-dev \
        unzip \
    && docker-php-ext-install -j"$(nproc)" \
        bcmath \
        intl \
        mbstring \
        pcntl \
        pdo_mysql \
        pdo_sqlite \
        zip \
    && apt-get purge -y --auto-remove \
    && rm -rf /var/lib/apt/lists/* /tmp/*

RUN groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid app --create-home app

WORKDIR /var/www/html/backend

COPY --from=vendor --chown=app:app /app/backend/vendor ./vendor
COPY --chown=app:app backend ./

RUN mkdir -p \
        bootstrap/cache \
        storage/framework/cache \
        storage/framework/sessions \
        storage/framework/views \
        storage/logs \
    && chown -R app:app bootstrap/cache storage \
    && chmod -R ug+rwX bootstrap/cache storage

USER app

ENTRYPOINT []
CMD ["php", "-v"]
