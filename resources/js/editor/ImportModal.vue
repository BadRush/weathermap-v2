<script setup lang="ts">
import { ref, watch } from 'vue';
import { apiUpload } from '../shared/api';
import type { ImportReport, JsonImportResult } from '../shared/types';

const props = defineProps<{
    open: boolean;
}>();

const emit = defineEmits<{
    (e: 'close'): void;
}>();

type ImportMode = 'conf' | 'json';
type ModalImportResult =
    | { kind: 'conf'; map: { id: number; name: string; editUrl: string }; report: ImportReport }
    | { kind: 'json'; payload: JsonImportResult };

const dialogRef = ref<HTMLDialogElement | null>(null);
const fileInputRef = ref<HTMLInputElement | null>(null);
const mode = ref<ImportMode>('conf');
const mapName = ref('');
const rawContent = ref('');
const selectedFile = ref<File | null>(null);
const importing = ref(false);
const errorMsg = ref<string | null>(null);
const result = ref<ModalImportResult | null>(null);

function clearFileInput(): void {
    selectedFile.value = null;
    if (fileInputRef.value) {
        fileInputRef.value.value = '';
    }
}

function switchMode(nextMode: ImportMode): void {
    mode.value = nextMode;
    clearFileInput();
    errorMsg.value = null;
    result.value = null;
}

watch(
    () => props.open,
    (isOpen) => {
        if (isOpen) {
            mode.value = 'conf';
            mapName.value = '';
            rawContent.value = '';
            clearFileInput();
            result.value = null;
            errorMsg.value = null;
            if (typeof dialogRef.value?.showModal === 'function') {
                dialogRef.value.showModal();
            }
        } else if (typeof dialogRef.value?.close === 'function') {
            dialogRef.value.close();
        }
    },
);

function onFileSelect(e: Event): void {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    selectedFile.value = file;
    const lower = file?.name.toLowerCase() ?? '';
    if (lower.endsWith('.json')) {
        mode.value = 'json';
    } else if (lower.endsWith('.conf')) {
        mode.value = 'conf';
    }
}

async function submitImport(): Promise<void> {
    importing.value = true;
    errorMsg.value = null;
    try {
        const fd = new FormData();
        if (mapName.value.trim() !== '') fd.append('name', mapName.value.trim());
        if (selectedFile.value) {
            fd.append('file', selectedFile.value);
        } else {
            fd.append('content', rawContent.value);
        }
        if (mode.value === 'json') {
            const payload = await apiUpload<JsonImportResult>('/weathermap/api/maps/import-json', fd);
            result.value = { kind: 'json', payload };
        } else {
            const payload = await apiUpload<{ map: { id: number; name: string; editUrl: string }; report: ImportReport }>(
                '/weathermap/api/import',
                fd,
            );
            result.value = { kind: 'conf', map: payload.map, report: payload.report };
        }
    } catch (e) {
        errorMsg.value = e instanceof Error ? e.message : 'Import failed.';
    } finally {
        importing.value = false;
    }
}
</script>

<template>
    <dialog ref="dialogRef" class="wm-dialog" aria-labelledby="wm-import-title" @cancel.prevent="emit('close')">
        <div class="wm-dialog-header">
            <h3 id="wm-import-title" style="margin: 0; font-size: 16px">Import Weathermap</h3>
            <button type="button" class="wm-btn" aria-label="Close" @click="emit('close')">&times;</button>
        </div>

        <div class="wm-dialog-body">
            <template v-if="!result">
                <div style="display: flex; gap: 6px; margin-bottom: 12px">
                    <button
                        type="button"
                        data-testid="import-tab-conf"
                        class="wm-btn"
                        :class="{ 'wm-btn-active': mode === 'conf' }"
                        style="flex: 1"
                        @click="switchMode('conf')"
                    >
                        Classic .conf
                    </button>
                    <button
                        type="button"
                        data-testid="import-tab-json"
                        class="wm-btn"
                        :class="{ 'wm-btn-active': mode === 'json' }"
                        style="flex: 1"
                        @click="switchMode('json')"
                    >
                        Backup .json
                    </button>
                </div>

                <div class="wm-field">
                    <label class="wm-label" for="wm-imp-name">
                        {{ mode === 'json' ? 'Map Name (optional, overrides backup name)' : 'Map Name (optional, overrides TITLE)' }}
                    </label>
                    <input id="wm-imp-name" v-model="mapName" class="wm-input" type="text" placeholder="Core Backbone" />
                </div>

                <div class="wm-field">
                    <label class="wm-label" for="wm-imp-file">
                        {{ mode === 'json' ? 'Upload .weathermap.json backup' : 'Upload .conf file' }}
                    </label>
                    <input
                        id="wm-imp-file"
                        ref="fileInputRef"
                        type="file"
                        :accept="mode === 'json' ? '.json,.weathermap.json' : '.conf,.txt'"
                        class="wm-input"
                        @change="onFileSelect"
                    />
                </div>

                <div class="wm-field">
                    <label class="wm-label" for="wm-imp-text">
                        {{ mode === 'json' ? 'Or paste .json backup contents' : 'Or paste .conf contents' }}
                    </label>
                    <textarea
                        id="wm-imp-text"
                        v-model="rawContent"
                        rows="8"
                        class="wm-input"
                        style="font-family: ui-monospace, monospace"
                        :placeholder="
                            mode === 'json'
                                ? '{&quot;format&quot;:&quot;weathermap-v2-export&quot;,&quot;document&quot;:{...}}'
                                : 'WIDTH 1000\nHEIGHT 640\nNODE rtr1\n  POSITION 200 300'
                        "
                    />
                </div>

                <div v-if="errorMsg" style="color: #fca5a5; font-size: 13px" role="alert">{{ errorMsg }}</div>
            </template>

            <template v-else-if="result.kind === 'conf'">
                <div style="margin-bottom: 12px; padding: 10px; border-radius: 8px; background: rgba(34, 197, 94, 0.14); border: 1px solid rgba(34, 197, 94, 0.4)">
                    <strong>Imported "{{ result.map.name }}"</strong> —
                    {{ result.report.nodesImported }} nodes, {{ result.report.linksImported }} links,
                    {{ result.report.scalesImported }} custom scales.
                </div>

                <div v-if="result.report.convertedTargets.length > 0" class="wm-field">
                    <div class="wm-label">Converted Targets</div>
                    <ul style="margin: 4px 0 0 18px; font-size: 12px; color: var(--wm-fg)">
                        <li v-for="(item, i) in result.report.convertedTargets" :key="i">{{ item }}</li>
                    </ul>
                </div>

                <div v-if="result.report.warnings.length > 0" class="wm-field">
                    <div class="wm-label" style="color: #fde68a">Warnings</div>
                    <ul style="margin: 4px 0 0 18px; font-size: 12px; color: #fde68a">
                        <li v-for="(w, i) in result.report.warnings" :key="i">{{ w }}</li>
                    </ul>
                </div>

                <div v-if="result.report.skippedDirectives.length > 0" style="font-size: 12px; color: var(--wm-muted)">
                    Skipped legacy directives: {{ result.report.skippedDirectives.join(', ') }}
                </div>
            </template>

            <template v-else>
                <div style="margin-bottom: 12px; padding: 10px; border-radius: 8px; background: rgba(34, 197, 94, 0.14); border: 1px solid rgba(34, 197, 94, 0.4)">
                    <strong>Imported "{{ result.payload.map.name }}"</strong> —
                    {{ result.payload.summary.nodesImported }} nodes, {{ result.payload.summary.linksImported }} links,
                    {{ result.payload.summary.annotationsImported }} labels, {{ result.payload.summary.scalesImported }} scales.
                </div>

                <div v-if="result.payload.warnings.length > 0" class="wm-field">
                    <div class="wm-label" style="color: #fde68a">Cross-Server Sanitation Warnings</div>
                    <ul style="margin: 4px 0 0 18px; font-size: 12px; color: #fde68a">
                        <li v-for="(w, i) in result.payload.warnings" :key="i">{{ w }}</li>
                    </ul>
                </div>
            </template>
        </div>

        <div class="wm-dialog-footer">
            <button type="button" class="wm-btn" @click="emit('close')">Close</button>
            <button
                v-if="!result"
                type="button"
                class="wm-btn wm-btn-primary"
                :disabled="importing"
                @click="submitImport"
            >
                {{ importing ? 'Importing...' : mode === 'json' ? 'Import JSON Backup' : 'Import Draft Map' }}
            </button>
            <a
                v-else
                class="wm-btn wm-btn-primary"
                :href="result.kind === 'json' ? result.payload.map.editUrl : result.map.editUrl"
            >
                Open Imported Map
            </a>
        </div>
    </dialog>
</template>
