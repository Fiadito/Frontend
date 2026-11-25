<script setup>
import {computed} from 'vue';

/**
 * Colored status pill: Pendiente, Pagado, En mora, Gracia total, Activo, Inactivo...
 * With days > 0 and status EN_MORA it also shows the days past due ("En mora · 5 días").
 */
const props = defineProps({status: {type: String, required: true}, days: {type: Number, default: 0}});

const config = {
  PENDIENTE: {label: 'Pendiente', tone: 'warn', icon: 'pi pi-clock'},
  PAGADA: {label: 'Pagado', tone: 'ok', icon: 'pi pi-check'},
  EN_MORA: {label: 'En mora', tone: 'bad', icon: 'pi pi-exclamation-circle'},
  GRACIA: {label: 'Gracia total', tone: 'info', icon: 'pi pi-pause-circle'},
  ACTIVO: {label: 'Activo', tone: 'ok', icon: ''},
  INACTIVO: {label: 'Inactivo', tone: 'muted', icon: ''}
};

const item = computed(() => config[props.status] ?? {label: props.status, tone: 'info', icon: ''});
const daysLabel = computed(() => (props.status === 'EN_MORA' && props.days > 0 ? ` · ${props.days} día${props.days === 1 ? '' : 's'}` : ''));
</script>

<template>
  <span class="fi-badge" :class="`fi-badge--${item.tone}`"><i v-if="item.icon" :class="item.icon" aria-hidden="true"></i>{{ item.label }}{{ daysLabel }}</span>
</template>
