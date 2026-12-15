FROM php:8.5-fpm-bookworm
RUN apt-get update \
    && apt-get install -y --no-install-recommends libonig-dev \
    && docker-php-ext-install -j"$(nproc)" mbstring \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /data \
    && chown www-data:www-data /data
WORKDIR /app
COPY src /app/src
COPY migrations /app/migrations
COPY bin /app/bin
COPY public /app/public
