<?php

declare(strict_types=1);

return [
    'rrd_dir' => env('WEATHERMAP_RRD_DIR'),
    'rrdtool' => env('WEATHERMAP_RRDTOOL', 'rrdtool'),
    'rrdcached' => env('WEATHERMAP_RRDCACHED'),
    'rrd_timeout' => (int) env('WEATHERMAP_RRD_TIMEOUT', 5),
    'storage_dir' => env('WEATHERMAP_STORAGE_DIR'),
    'vite_dev_server' => env('WEATHERMAP_VITE_DEV_SERVER'),
    'schedule_enabled' => env('WEATHERMAP_SCHEDULE_ENABLED', true),
    'schedule_cron' => env('WEATHERMAP_SCHEDULE_CRON', '2-59/5 * * * *'),
    'png_lock_wait_seconds' => (int) env('WEATHERMAP_PNG_LOCK_WAIT_SECONDS', 15),
    'timezone' => env('WEATHERMAP_TIMEZONE', 'Asia/Jakarta'),
];
