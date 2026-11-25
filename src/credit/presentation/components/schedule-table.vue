<script setup>
import {computed} from 'vue';
import {useFormatting} from '@/shared/presentation/composables/use-formatting.js';
import StatusBadge from '@/shared/presentation/components/status-badge.vue';

/**
 * Payment plan table: n_cuota, fecha_vencimiento, saldo_inicial, interés, amortización, cuota, saldo_final (French method).
 * Fortnights of total grace are highlighted: amount 0 and their interest is added to the balance (capitalized).
 * With showStatus, overdue installments also show their days past due.
 */
const props = defineProps({
  rows: {type: Array, required: true},
  total: {type: Number, default: null},
  currency: {type: String, default: 'PEN'},
  showStatus: {type: Boolean, default: false},
  /** Adds the simulated late interest of each row at a given date (rows need lateInterest and totalWithLate). */
  showLate: {type: Boolean, default: false}
});
const {formatMoney, formatDate} = useFormatting();

const rowClass = data => (data.grace ? 'grace-row' : null);
const hasGrace = computed(() => props.rows.some(row => row.grace));
</script>

<template>
  <p v-if="hasGrace" class="grace-note">
    <i class="pi pi-pause-circle" aria-hidden="true"></i>
    Periodo de gracia total: en esas quincenas no se paga y el interés se suma al saldo (SF = SI + I). La cuota fija se calcula
    sobre el saldo capitalizado con las quincenas restantes.
  </p>
  <pv-data-table :value="rows" data-key="number" scrollable size="small" :row-class="rowClass">
    <pv-column field="number" header="N°" style="width: 4rem"/>
    <pv-column header="Vencimiento">
      <template #body="{ data }">{{ formatDate(data.dueDate) }}</template>
    </pv-column>
    <pv-column header="Plazo gracia" header-class="pg-col" body-class="pg-col">
      <template #header>
        <span v-tooltip.top="'Periodo de gracia: T = gracia total (no se paga y el interés se capitaliza), S = sin gracia'" class="pg-help">
          <i class="pi pi-info-circle" aria-hidden="true"></i>
        </span>
      </template>
      <template #body="{ data }">
        <span :class="['pg', data.grace ? 'pg--t' : 'pg--s']" :aria-label="data.grace ? 'Gracia total' : 'Sin gracia'">{{ data.grace ? 'T' : 'S' }}</span>
      </template>
    </pv-column>
    <pv-column header="Saldo inicial" body-class="fi-table-number" header-class="fi-table-number">
      <template #body="{ data }"><span class="fi-money">{{ formatMoney(data.openingBalance, currency) }}</span></template>
    </pv-column>
    <pv-column header="Interés" body-class="fi-table-number" header-class="fi-table-number">
      <template #body="{ data }">
        <span class="fi-money">{{ formatMoney(data.interest, currency) }}</span>
        <small v-if="data.grace" class="capitalized">capitalizado</small>
      </template>
    </pv-column>
    <pv-column header="Amortización" body-class="fi-table-number" header-class="fi-table-number">
      <template #body="{ data }"><span class="fi-money">{{ formatMoney(data.amortization, currency) }}</span></template>
    </pv-column>
    <pv-column header="Cuota" body-class="fi-table-number" header-class="fi-table-number">
      <template #body="{ data }">
        <span v-if="data.grace" class="fi-money fi-soft">{{ formatMoney(0, currency) }}</span>
        <strong v-else class="fi-money">{{ formatMoney(data.amount, currency) }}</strong>
      </template>
    </pv-column>
    <pv-column header="Saldo final" body-class="fi-table-number" header-class="fi-table-number">
      <template #body="{ data }"><span class="fi-money">{{ formatMoney(data.closingBalance, currency) }}</span></template>
    </pv-column>
    <pv-column v-if="showLate" header="Mora" body-class="fi-table-number" header-class="fi-table-number">
      <template #body="{ data }">
        <span :class="['fi-money', data.lateInterest > 0 ? 'late-amount' : 'fi-soft']">{{ formatMoney(data.lateInterest ?? 0, currency) }}</span>
      </template>
    </pv-column>
    <pv-column v-if="showLate" header="Total con mora" body-class="fi-table-number" header-class="fi-table-number">
      <template #body="{ data }"><span class="fi-money">{{ formatMoney(data.totalWithLate ?? data.amount, currency) }}</span></template>
    </pv-column>
    <pv-column v-if="showStatus" header="Estado">
      <template #body="{ data }">
        <status-badge :status="data.status" :days="data.lateDays ?? 0"/>
      </template>
    </pv-column>
    <template v-if="total !== null" #footer>
      <div class="total">Total a pagar (capital + interés): <strong class="fi-money">{{ formatMoney(total, currency) }}</strong></div>
    </template>
  </pv-data-table>
  <p class="pg-legend"><strong>Plazo gracia:</strong> <span class="pg pg--t">T</span> gracia total · <span class="pg pg--s">S</span> sin gracia</p>
</template>

<style scoped>
.total {
  text-align: right;
}

.grace-note {
  display: flex;
  gap: .5rem;
  align-items: flex-start;
  margin: 0 0 .75rem;
  font-size: .85rem;
  color: var(--fi-muted);
}

.pg {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.6rem;
  height: 1.6rem;
  border-radius: .4rem;
  font-weight: 700;
  font-size: .8rem;
}

.pg--t {
  background: var(--fi-primary-surface);
  color: var(--fi-primary);
  border: 1px solid var(--fi-primary);
}

.pg--s {
  background: var(--fi-surface-muted, #f1f5f9);
  color: var(--fi-muted);
}

:deep(.pg-col) {
  text-align: center;
  width: 6.5rem;
}

.pg-help {
  margin-left: .3rem;
  color: var(--fi-soft);
  cursor: help;
}

.pg-legend {
  display: flex;
  align-items: center;
  gap: .4rem;
  margin: .6rem 0 0;
  font-size: .8rem;
  color: var(--fi-muted);
}

.pg-legend .pg {
  width: 1.3rem;
  height: 1.3rem;
  font-size: .7rem;
}

.late-amount {
  color: var(--fi-bad);
  font-weight: 600;
}

.capitalized {
  display: block;
  font-size: .72rem;
  color: var(--fi-soft);
}

:deep(.grace-row) {
  background: var(--fi-primary-surface);
}
</style>
