@if(!empty($maps) && count($maps) > 0)
<div class="tw:mb-5 tw:rounded-lg tw:border tw:border-gray-300 tw:shadow-sm tw:dark:border-dark-gray-200">
    <div class="tw:px-4 tw:py-2.5 tw:bg-neutral-100 tw:border-b tw:border-gray-300 tw:text-neutral-700 tw:dark:bg-dark-gray-200 tw:dark:border-zinc-800 tw:dark:text-dark-white-200" style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
        <strong>{{ __('weathermap::weathermap.device_overview_title') }}</strong>
        <a href="{{ route('weathermap.index') }}" style="font-size: 12px; text-decoration: none;">{{ __('weathermap::weathermap.title') }} &rarr;</a>
    </div>
    <div class="tw:flex tw:min-w-0 tw:flex-col tw:bg-white tw:divide-y tw:divide-gray-300 tw:dark:bg-dark-gray-400 tw:dark:divide-zinc-800">
        @foreach($maps as $wmMap)
            <div class="tw:px-4 tw:py-2" style="display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
                <a href="{{ route('weathermap.maps.show', $wmMap) }}" style="display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; text-decoration: none;">
                    <img
                        src="{{ route('weathermap.maps.thumb', $wmMap) }}"
                        alt="{{ $wmMap->name }}"
                        loading="lazy"
                        style="width: 56px; height: 36px; object-fit: contain; border-radius: 4px; background: #020617; border: 1px solid #334155; flex: 0 0 auto;"
                        onerror="this.style.display='none'"
                    >
                    <span style="font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">{{ $wmMap->name }}</span>
                </a>
                <div style="display: flex; align-items: center; gap: 6px; flex: 0 0 auto; font-size: 12px;">
                    <a href="{{ route('weathermap.maps.show', $wmMap) }}" class="btn btn-xs btn-primary">{{ __('weathermap::weathermap.view') }}</a>
                    <a href="{{ route('weathermap.maps.png', $wmMap) }}" target="_blank" rel="noopener" class="btn btn-xs btn-default">{{ __('weathermap::weathermap.png') }}</a>
                    @if(!empty($canEdit))
                        <a href="{{ route('weathermap.maps.edit', $wmMap) }}" class="btn btn-xs btn-default">{{ __('weathermap::weathermap.edit') }}</a>
                    @endif
                </div>
            </div>
        @endforeach
    </div>
</div>
@endif
