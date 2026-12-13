<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Hooks;

use BadRush\Weathermap\Policies\WeathermapMapPolicy;
use BadRush\Weathermap\Render\GdRenderer;
use BadRush\Weathermap\Support\LibreNmsBridge;
use Illuminate\Contracts\Auth\Authenticatable;
use LibreNMS\Interfaces\Plugins\Hooks\SettingsHook;

final class Settings implements SettingsHook
{
    public function authorize(Authenticatable $user, WeathermapMapPolicy $policy): bool
    {
        return $policy->canEdit($user);
    }

    /**
     * @param  array<string, mixed>  $settings
     * @return array<string, mixed>
     */
    public function handle(string $pluginName, array $settings): array
    {
        LibreNmsBridge::ensureEditPermissionExists();

        $merged = array_merge([
            'default_refresh_seconds' => 60,
            'default_rrd_period' => 900,
            'editor_roles' => '',
            'timezone' => LibreNmsBridge::DEFAULT_TIMEZONE,
            'png_rendering_enabled' => true,
        ], $settings);

        $pngRaw = $merged['png_rendering_enabled'];
        $merged['png_rendering_enabled'] = is_bool($pngRaw)
            ? $pngRaw
            : (filter_var($pngRaw, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE) ?? true);

        return [
            'title' => __('weathermap::weathermap.settings_title'),
            'content_view' => 'weathermap::settings',
            'settings' => $merged,
            'hasGd' => GdRenderer::hasGd(),
            'hasFreeType' => GdRenderer::hasFreeType(),
        ];
    }
}
