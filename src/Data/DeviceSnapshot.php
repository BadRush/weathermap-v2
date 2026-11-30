<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Data;

final readonly class DeviceSnapshot
{
    public const string STATE_UP = 'up';

    public const string STATE_DOWN = 'down';

    public const string STATE_DISABLED = 'disabled';

    public const string STATE_IGNORED_DOWN = 'ignored-down';

    public function __construct(
        public int $deviceId,
        public string $hostname,
        public string $sysName = '',
        public ?string $ip = null,
        public string $os = '',
        public bool $status = true,
        public bool $disabled = false,
        public bool $ignore = false,
        public bool $ignoreStatus = false,
        public string $statusReason = '',
        public ?int $uptimeSeconds = null,
    ) {}

    public function state(): string
    {
        if ($this->disabled) {
            return self::STATE_DISABLED;
        }
        if (! $this->status) {
            if ($this->ignore || $this->ignoreStatus) {
                return self::STATE_IGNORED_DOWN;
            }

            return self::STATE_DOWN;
        }

        return self::STATE_UP;
    }

    public static function formatUptime(?int $seconds): ?string
    {
        if ($seconds === null || $seconds <= 0) {
            return null;
        }
        if ($seconds < 60) {
            return "{$seconds}s";
        }

        $days = intdiv($seconds, 86400);
        $rem = $seconds % 86400;
        $hours = intdiv($rem, 3600);
        $minutes = intdiv($rem % 3600, 60);

        $parts = [];
        if ($days > 0) {
            $parts[] = "{$days}d";
        }
        if ($hours > 0 || $days > 0) {
            $parts[] = "{$hours}h";
        }
        $parts[] = "{$minutes}m";

        return implode(' ', $parts);
    }
}
