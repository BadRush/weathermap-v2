<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Http\Controllers;

use App\Models\Device;
use App\Models\Link;
use App\Models\Port;
use App\Models\User;
use BadRush\Weathermap\Policies\WeathermapMapPolicy;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Role;
use Throwable;

/**
 * Provides permission-filtered Device & Port pickers for the Drag & Drop Editor,
 * honoring LibreNMS's `Device::hasAccess($user)` and `Port::hasAccess($user)` scopes.
 */
final class LookupController extends Controller
{
    public function __construct(
        private readonly WeathermapMapPolicy $policy,
    ) {}

    public function devices(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_if($user === null, 401);
        abort_unless($this->policy->create($user), 403);

        $q = trim($request->string('q')->toString());
        $limit = max(1, min(50, $request->integer('limit', 25)));

        if (class_exists(Device::class)) {
            $deviceClass = Device::class;
            $query = $deviceClass::query();
            $model = $query->getModel();
            if (is_object($model) && method_exists($model, 'scopeHasAccess')) {
                $query->hasAccess($user);
            }
            if ($q !== '') {
                $like = '%'.$q.'%';
                $query->where(static function ($sub) use ($like): void {
                    $sub->where('hostname', 'like', $like)
                        ->orWhere('sysName', 'like', $like)
                        ->orWhere('display', 'like', $like)
                        ->orWhere('ip', 'like', $like);
                });
            }

            $items = $query->orderBy('hostname')->limit($limit)->get()->map(static fn ($d): array => [
                'device_id' => (int) $d->device_id,
                'hostname' => (string) $d->hostname,
                'display' => (string) ($d->display ?? $d->hostname),
                'os' => (string) ($d->os ?? ''),
                'status' => (bool) ($d->status ?? true),
            ])->values()->all();

            return response()->json(['devices' => $items]);
        }

        $query = DB::table('devices');
        if ($q !== '') {
            $like = '%'.$q.'%';
            $query->where(static function ($sub) use ($like): void {
                $sub->where('hostname', 'like', $like)
                    ->orWhere('sysName', 'like', $like);
            });
        }

        $items = $query->orderBy('hostname')->limit($limit)->get()->map(static fn (object $d): array => [
            'device_id' => (int) $d->device_id,
            'hostname' => (string) $d->hostname,
            'display' => (string) ($d->sysName ?: $d->hostname),
            'os' => (string) ($d->os ?? ''),
            'status' => (bool) ($d->status ?? true),
        ])->values()->all();

        return response()->json(['devices' => $items]);
    }

    public function ports(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_if($user === null, 401);
        abort_unless($this->policy->create($user), 403);

        $q = trim($request->string('q')->toString());
        $deviceId = $request->query('device_id');
        $limit = max(1, min(60, $request->integer('limit', 30)));

        if (class_exists(Port::class)) {
            $portClass = Port::class;
            $query = $portClass::query()->with('device');
            $model = $query->getModel();
            if (is_object($model) && method_exists($model, 'scopeHasAccess')) {
                $query->hasAccess($user);
            }
            if (is_numeric($deviceId)) {
                $query->where('ports.device_id', (int) $deviceId);
            }
            if ($q !== '') {
                $like = '%'.$q.'%';
                $query->where(static function ($sub) use ($like): void {
                    $sub->where('ifName', 'like', $like)
                        ->orWhere('ifDescr', 'like', $like)
                        ->orWhere('ifAlias', 'like', $like)
                        ->orWhereHas('device', static function ($dq) use ($like): void {
                            $dq->where('hostname', 'like', $like)->orWhere('display', 'like', $like);
                        });
                });
            }

            $items = $query->orderBy('port_id')->limit($limit)->get()->map(static fn ($p): array => [
                'port_id' => (int) $p->port_id,
                'device_id' => (int) $p->device_id,
                'hostname' => is_object($p->device) ? (string) ($p->device->hostname ?? '') : '',
                'ifName' => (string) ($p->ifName ?: $p->ifDescr),
                'ifAlias' => (string) ($p->ifAlias ?? ''),
                'ifSpeed' => (float) ($p->ifSpeed ?? 0),
                'ifOperStatus' => is_object($p->ifOperStatus) && isset($p->ifOperStatus->value)
                    ? (string) $p->ifOperStatus->value
                    : (string) ($p->ifOperStatus ?? 'up'),
            ])->values()->all();

            return response()->json(['ports' => $items]);
        }

        $query = DB::table('ports')
            ->leftJoin('devices', 'devices.device_id', '=', 'ports.device_id')
            ->select([
                'ports.port_id',
                'ports.device_id',
                'devices.hostname',
                'ports.ifName',
                'ports.ifDescr',
                'ports.ifAlias',
                'ports.ifSpeed',
                'ports.ifOperStatus',
            ]);

        if (is_numeric($deviceId)) {
            $query->where('ports.device_id', (int) $deviceId);
        }
        if ($q !== '') {
            $like = '%'.$q.'%';
            $query->where(static function ($sub) use ($like): void {
                $sub->where('ports.ifName', 'like', $like)
                    ->orWhere('ports.ifDescr', 'like', $like)
                    ->orWhere('ports.ifAlias', 'like', $like)
                    ->orWhere('devices.hostname', 'like', $like);
            });
        }

        $items = $query->orderBy('ports.port_id')->limit($limit)->get()->map(static fn (object $p): array => [
            'port_id' => (int) $p->port_id,
            'device_id' => (int) $p->device_id,
            'hostname' => (string) ($p->hostname ?? ''),
            'ifName' => (string) ($p->ifName ?: ($p->ifDescr ?? '')),
            'ifAlias' => (string) ($p->ifAlias ?? ''),
            'ifSpeed' => (float) ($p->ifSpeed ?? 0),
            'ifOperStatus' => (string) ($p->ifOperStatus ?? 'up'),
        ])->values()->all();

        return response()->json(['ports' => $items]);
    }

    public function neighbors(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_if($user === null, 401);
        abort_unless($this->policy->create($user), 403);

        $deviceA = $request->integer('device_a');
        $deviceB = $request->integer('device_b');
        if ($deviceA <= 0 || $deviceB <= 0 || $deviceA === $deviceB) {
            return response()->json(['neighbors' => []]);
        }

        if (! Schema::hasTable('links')) {
            return response()->json(['neighbors' => []]);
        }

        // Verify the user has access to BOTH endpoint devices before inspecting neighbor links
        if (class_exists(Device::class)) {
            $deviceClass = Device::class;
            $devQuery = $deviceClass::query();
            $devModel = $devQuery->getModel();
            if (is_object($devModel) && method_exists($devModel, 'scopeHasAccess')) {
                $accessibleCount = $devQuery
                    ->hasAccess($user)
                    ->whereIn('devices.device_id', [$deviceA, $deviceB])
                    ->count();
                if ($accessibleCount < 2) {
                    return response()->json(['neighbors' => []]);
                }
            }
        }

        /** @var list<array{local_device_id: int, local_port_id: int, remote_device_id: int, remote_port_id: int, protocol: string, remote_port: string}> $rawRows */
        $rawRows = [];
        if (class_exists(Link::class)) {
            $linkClass = Link::class;
            $query = $linkClass::query();
            $model = $query->getModel();
            if (is_object($model) && method_exists($model, 'scopeHasAccess')) {
                $query->hasAccess($user);
            }
            $rows = $query
                ->where('active', 1)
                ->where('local_port_id', '>', 0)
                ->where('remote_port_id', '>', 0)
                ->where(static function ($q) use ($deviceA, $deviceB): void {
                    $q->where(static function ($sub) use ($deviceA, $deviceB): void {
                        $sub->where('local_device_id', $deviceA)->where('remote_device_id', $deviceB);
                    })->orWhere(static function ($sub) use ($deviceA, $deviceB): void {
                        $sub->where('local_device_id', $deviceB)->where('remote_device_id', $deviceA);
                    });
                })
                ->limit(64)
                ->get();

            foreach ($rows as $row) {
                $rawRows[] = [
                    'local_device_id' => (int) ($row->local_device_id ?? 0),
                    'local_port_id' => (int) ($row->local_port_id ?? 0),
                    'remote_device_id' => (int) ($row->remote_device_id ?? 0),
                    'remote_port_id' => (int) ($row->remote_port_id ?? 0),
                    'protocol' => strtolower(trim((string) ($row->protocol ?? ''))),
                    'remote_port' => (string) ($row->remote_port ?? ''),
                ];
            }
        } else {
            $rows = DB::table('links')
                ->where('active', 1)
                ->where('local_port_id', '>', 0)
                ->where('remote_port_id', '>', 0)
                ->where(static function ($q) use ($deviceA, $deviceB): void {
                    $q->where(static function ($sub) use ($deviceA, $deviceB): void {
                        $sub->where('local_device_id', $deviceA)->where('remote_device_id', $deviceB);
                    })->orWhere(static function ($sub) use ($deviceA, $deviceB): void {
                        $sub->where('local_device_id', $deviceB)->where('remote_device_id', $deviceA);
                    });
                })
                ->limit(64)
                ->get();

            foreach ($rows as $row) {
                $rawRows[] = [
                    'local_device_id' => (int) ($row->local_device_id ?? 0),
                    'local_port_id' => (int) ($row->local_port_id ?? 0),
                    'remote_device_id' => (int) ($row->remote_device_id ?? 0),
                    'remote_port_id' => (int) ($row->remote_port_id ?? 0),
                    'protocol' => strtolower(trim((string) ($row->protocol ?? ''))),
                    'remote_port' => (string) ($row->remote_port ?? ''),
                ];
            }
        }

        if ($rawRows === []) {
            return response()->json(['neighbors' => []]);
        }

        // Normalize orientation to (deviceA -> deviceB) and deduplicate reciprocal A->B & B->A rows
        /** @var array<string, array{port_a_id: int, port_b_id: int, protocol: string, fallback_a: string, fallback_b: string}> $pairs */
        $pairs = [];
        $portIds = [];
        foreach ($rawRows as $r) {
            if ($r['local_device_id'] === $deviceA && $r['remote_device_id'] === $deviceB) {
                $portAId = $r['local_port_id'];
                $portBId = $r['remote_port_id'];
                $fallbackA = '';
                $fallbackB = $r['remote_port'];
            } elseif ($r['local_device_id'] === $deviceB && $r['remote_device_id'] === $deviceA) {
                $portAId = $r['remote_port_id'];
                $portBId = $r['local_port_id'];
                $fallbackA = $r['remote_port'];
                $fallbackB = '';
            } else {
                continue;
            }

            if ($portAId <= 0 || $portBId <= 0) {
                continue;
            }

            $key = "{$portAId}:{$portBId}";
            if (! isset($pairs[$key])) {
                $pairs[$key] = [
                    'port_a_id' => $portAId,
                    'port_b_id' => $portBId,
                    'protocol' => $r['protocol'],
                    'fallback_a' => $fallbackA,
                    'fallback_b' => $fallbackB,
                ];
            } else {
                if ($pairs[$key]['protocol'] === '' && $r['protocol'] !== '') {
                    $pairs[$key]['protocol'] = $r['protocol'];
                }
                if ($pairs[$key]['fallback_a'] === '' && $fallbackA !== '') {
                    $pairs[$key]['fallback_a'] = $fallbackA;
                }
                if ($pairs[$key]['fallback_b'] === '' && $fallbackB !== '') {
                    $pairs[$key]['fallback_b'] = $fallbackB;
                }
            }

            $portIds[$portAId] = true;
            $portIds[$portBId] = true;
        }

        if ($pairs === []) {
            return response()->json(['neighbors' => []]);
        }

        $portIdList = array_keys($portIds);
        /** @var array<int, array{name: string, alias: string, speed: float, is_oper_up: bool}> $portMeta */
        $portMeta = [];

        if (class_exists(Port::class)) {
            $portClass = Port::class;
            $portQuery = $portClass::query()->whereIn('ports.port_id', $portIdList);
            $portModel = $portQuery->getModel();
            if (is_object($portModel) && method_exists($portModel, 'scopeHasAccess')) {
                $portQuery->hasAccess($user);
            }
            foreach ($portQuery->get() as $p) {
                $pid = (int) $p->port_id;
                $oper = $p->ifOperStatus ?? 'up';
                $operStr = is_object($oper) && isset($oper->value) ? (string) $oper->value : (string) $oper;
                $portMeta[$pid] = [
                    'name' => (string) ($p->ifName ?: ($p->ifDescr ?: ('Port #'.$pid))),
                    'alias' => (string) ($p->ifAlias ?? ''),
                    'speed' => (float) ($p->ifSpeed ?? 0),
                    'is_oper_up' => strtolower($operStr) === 'up',
                ];
            }
        } else {
            $rows = DB::table('ports')
                ->whereIn('ports.port_id', $portIdList)
                ->select(['port_id', 'ifName', 'ifDescr', 'ifAlias', 'ifSpeed', 'ifOperStatus'])
                ->get();
            foreach ($rows as $p) {
                $pid = (int) $p->port_id;
                $portMeta[$pid] = [
                    'name' => (string) ($p->ifName ?: ($p->ifDescr ?: ('Port #'.$pid))),
                    'alias' => (string) ($p->ifAlias ?? ''),
                    'speed' => (float) ($p->ifSpeed ?? 0),
                    'is_oper_up' => strtolower((string) ($p->ifOperStatus ?? 'up')) === 'up',
                ];
            }
        }

        $neighbors = [];
        foreach ($pairs as $pair) {
            $aId = $pair['port_a_id'];
            $bId = $pair['port_b_id'];
            if (! isset($portMeta[$aId]) || ! isset($portMeta[$bId])) {
                continue;
            }

            $metaA = $portMeta[$aId];
            $metaB = $portMeta[$bId];

            $neighbors[] = [
                'port_a_id' => $aId,
                'port_a_name' => $metaA['name'],
                'port_a_alias' => $metaA['alias'],
                'port_b_id' => $bId,
                'port_b_name' => $metaB['name'],
                'protocol' => $pair['protocol'] !== '' ? $pair['protocol'] : 'lldp',
                'if_speed' => $metaA['speed'] > 0.0 ? $metaA['speed'] : $metaB['speed'],
                'is_oper_up' => $metaA['is_oper_up'],
            ];
        }

        usort($neighbors, static fn (array $x, array $y): int => $x['port_a_id'] <=> $y['port_a_id']);

        return response()->json(['neighbors' => $neighbors]);
    }

    public function subjects(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_if($user === null, 401);
        abort_unless($this->policy->create($user), 403);

        $roles = ['admin', 'global-read', 'user'];
        if (class_exists(Role::class)) {
            try {
                $roles = Role::query()->orderBy('name')->pluck('name')->all();
            } catch (Throwable) {
                // Keep defaults if roles table not populated
            }
        }

        $users = [];
        try {
            $userTable = class_exists(User::class) ? (new User)->getTable() : 'users';
            $pk = class_exists(User::class) ? (new User)->getKeyName() : 'id';
            $rows = DB::table($userTable)->limit(200)->get();
            foreach ($rows as $row) {
                $id = $row->{$pk} ?? null;
                if ($id === null) {
                    continue;
                }
                $label = (string) ($row->username ?? $row->name ?? $row->email ?? ('User #'.$id));
                $users[] = ['id' => (string) $id, 'label' => $label];
            }
        } catch (Throwable) {
            // Optional
        }

        return response()->json([
            'roles' => $roles,
            'users' => $users,
        ]);
    }
}
