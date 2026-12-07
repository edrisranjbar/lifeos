# LifeOS on Laravel + Apache. Existing named MySQL and attachment volumes are unchanged.
FROM composer:2 AS composer-bin
FROM php:8.3-apache

RUN apt-get update \
    && apt-get install -y --no-install-recommends unzip \
    && rm -rf /var/lib/apt/lists/* \
    && docker-php-ext-install pdo_mysql \
    && a2enmod rewrite headers

ENV APP_DIR=/var/www/lifeos APP_ENV=production APP_DEBUG=false
WORKDIR ${APP_DIR}

COPY --from=composer-bin /usr/bin/composer /usr/local/bin/composer
COPY laravel/composer.json laravel/composer.lock ./laravel/
RUN COMPOSER_ALLOW_SUPERUSER=1 composer install --working-dir=laravel --no-dev --no-interaction --prefer-dist --no-scripts --no-autoloader --no-progress
COPY . .
COPY docker/config.php ./config.php
RUN COMPOSER_ALLOW_SUPERUSER=1 composer dump-autoload --working-dir=laravel --no-dev --optimize --no-interaction \
    && composer check-platform-reqs --working-dir=laravel --no-dev \
    && sed -ri "s#/var/www/html#${APP_DIR}/laravel/public#g" /etc/apache2/sites-available/000-default.conf \
    && printf '<Directory %s/laravel/public>\n    AllowOverride All\n    Require all granted\n</Directory>\nServerName localhost\n' "${APP_DIR}" > /etc/apache2/conf-available/lifeos.conf \
    && a2enconf lifeos \
    && mkdir -p /data/attachments laravel/bootstrap/cache laravel/storage/framework/cache laravel/storage/framework/sessions laravel/storage/framework/views laravel/storage/logs \
    && chown -R www-data:www-data /data/attachments laravel/bootstrap/cache laravel/storage \
    && ln -s /data/attachments "/var/www/.lifeos-files-$(php -r 'echo substr(hash("sha256", getenv("APP_DIR")), 0, 12);')"

VOLUME ["/data/attachments"]
EXPOSE 80
