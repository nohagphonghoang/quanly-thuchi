FROM php:8.3-apache

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONIOENCODING=utf-8 \
    PYTHONUTF8=1 \
    PYTHON_BIN=/opt/venv/bin/python \
    TESSERACT_CMD=/usr/bin/tesseract \
    TESSERACT_LANG=vie+eng \
    PORT=8080

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    python3 \
    python3-venv \
    python3-pip \
    tesseract-ocr \
    tesseract-ocr-vie \
    libonig-dev \
    && docker-php-ext-install pdo_mysql mbstring \
    && a2enmod rewrite headers \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# Cấu hình PHP upload và bảo mật cơ bản
RUN printf "upload_max_filesize=16M\npost_max_size=20M\nmax_execution_time=60\ndisplay_errors=Off\nlog_errors=On\n" \
    > /usr/local/etc/php/conf.d/app.ini

# Cho phép .htaccess trong /var/www/html
RUN sed -i 's/AllowOverride None/AllowOverride All/g' /etc/apache2/apache2.conf

WORKDIR /var/www/html

# Cài thư viện Python OCR/ML vào virtualenv riêng
COPY python/requirements.txt /tmp/requirements.txt
RUN python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/venv/bin/pip install --no-cache-dir -r /tmp/requirements.txt \
    && rm -f /tmp/requirements.txt

# Copy mã nguồn ứng dụng
COPY . /var/www/html/

# Đảm bảo không mang file demo credentials vào container & cấp quyền uploads
RUN rm -f /var/www/html/tk \
    && sed -i 's/\r$//' /var/www/html/docker-entrypoint.sh \
    && mkdir -p /var/www/html/uploads/csv /var/www/html/uploads/invoices \
    && chown -R www-data:www-data /var/www/html/uploads \
    && chmod -R 750 /var/www/html/uploads \
    && chmod +x /var/www/html/docker-entrypoint.sh

EXPOSE 8080
ENTRYPOINT ["/var/www/html/docker-entrypoint.sh"]
