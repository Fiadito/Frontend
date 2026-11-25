<script setup>
import {computed, ref, watch} from 'vue';
import {creditStore} from '@/credit/application/credit.store.js';
import {useFormatting} from '@/shared/presentation/composables/use-formatting.js';
import ScheduleTable from '@/credit/presentation/components/schedule-table.vue';
import SaleChangePanel from '@/credit/presentation/components/sale-change-panel.vue';
import StatusBadge from '@/shared/presentation/components/status-badge.vue';

/**
 * Plan de pagos de una venta, a un clic desde Socios, Panel, Registrar venta y Registrar pago.
 * Muestra la tasa pactada, su TEQ, el interés de cada cuota y permite modificar la venta (capital, fecha, modalidad, cuotas,
 * plazo de gracia y tasa) después de simular el cambio, además de ver la mora a una fecha (SaleChangePanel).
 */
const props = defineProps({
  visible: {type: Boolean, default: false},
  saleId: {type: Number, default: null},
  currency: {type: String, default: 'PEN'},
  editable: {type: Boolean, default: true},
  /** Open directly with the "Modificar plan" panel. */
  startEditing: {type: Boolean, default: false}
});
const emit = defineEmits(['update:visible', 'changed']);
const {formatMoney, formatDate, formatRate} = useFormatting();

const sale = ref(null);
const loading = ref(false);
const error = ref('');
const changing = ref(false);

const load = async () => {
  if (!props.saleId) return;
  loading.value = true;
  error.value = '';
  try {
    sale.value = await creditStore.find(props.saleId);
  } catch (message) {
    error.value = String(message);
  } finally {
    loading.value = false;
  }
};

watch(() => [props.visible, props.saleId], ([visible]) => {
  changing.value = props.startEditing;
  if (visible) load();
}, {immediate: true});

const rows = computed(() => {
  if (!sale.value) return [];
  if (sale.value.isInInstallments) {
    return sale.value.installments.map(i => ({
      number: i.number, dueDate: i.dueDate, openingBalance: i.openingBalance, interest: i.interest, amortization: i.amortization,
      amount: i.amount, closingBalance: i.closingBalance, status: i.status, grace: i.isGrace, lateDays: i.lateDays
    }));
  }
  return [{number: 1, dueDate: sale.value.paymentDate, openingBalance: sale.value.amount, interest: sale.value.interestTotal,
    amortization: sale.value.amount, amount: sale.value.totalToPay, closingBalance: 0, status: sale.value.status, grace: false,
    lateDays: sale.value.lateDays}];
});
/** The change was simulated and applied (PUT /ventas/{id}): show the new plan. */
const onApplied = updated => {
  sale.value = updated;
  changing.value = false;
  emit('changed', updated);
};
</script>

<template>
  <pv-dialog :visible="visible" modal header="Plan de pagos" :style="{ width: 'min(1040px, 96vw)' }" :draggable="false"
             @update:visible="emit('update:visible', $event)">
    <pv-message v-if="error" severity="error" :closable="false" role="alert" class="mb">{{ error }}</pv-message>
    <div v-if="loading" class="fi-empty"><i class="pi pi-spin pi-spinner"></i><span>Cargando el plan…</span></div>
    <template v-else-if="sale">
      <div class="head">
        <div>
          <strong>{{ sale.memberName }}</strong>
          <span class="fi-soft"> · {{ sale.productName }} × {{ sale.quantity }} · compra {{ formatDate(sale.purchaseDate) }}</span>
        </div>
        <status-badge :status="sale.status"/>
      </div>

      <div class="summary">
        <div><span>Monto (capital)</span><strong>{{ formatMoney(sale.amount, currency) }}</strong></div>
        <div><span>Tasa pactada</span><strong>{{ sale.ratePeriod }} {{ formatRate(sale.rateValue) }}</strong></div>
        <div><span>TEQ de cada cuota</span><strong>{{ formatRate(sale.periodRate) }}</strong></div>
        <div><span>TEA equivalente</span><strong>{{ formatRate(sale.annualRate) }}</strong></div>
        <div><span>{{ sale.isInInstallments ? `Cuota (${sale.installmentCount})` : 'Pago único' }}</span><strong>{{ formatMoney(sale.installmentAmount, currency) }}</strong></div>
        <div v-if="sale.graceCount"><span>Periodo de gracia</span><strong>{{ sale.graceCount }} quincena{{ sale.graceCount === 1 ? '' : 's' }} (total)</strong></div>
        <div v-if="sale.lateDays"><span>Días de atraso</span><strong class="late">{{ sale.lateDays }} día{{ sale.lateDays === 1 ? '' : 's' }}</strong></div>
        <div><span>Interés total</span><strong>{{ formatMoney(sale.interestTotal, currency) }}</strong></div>
        <div><span>Total a pagar</span><strong>{{ formatMoney(sale.totalToPay, currency) }}</strong></div>
      </div>

      <schedule-table :rows="rows" :currency="currency" show-status/>
      <p class="fi-formula">Método francés: C = P · i / (1 − (1 + i)^−n), con i = TEQ. Interés = saldo inicial × TEQ.<template v-if="sale.graceCount"> Con gracia total: en las {{ sale.graceCount }} primeras quincenas no se paga y SF = SI + I; luego n = {{ sale.installmentCount - sale.graceCount }} cuotas sobre el saldo capitalizado.</template> La mora solo se cobra si una cuota se paga después de su vencimiento.</p>

      <div v-if="editable && !sale.isPaid && !changing" class="change-cta">
        <span class="fi-muted">¿Quieres cambiar el capital, la tasa, las cuotas o el plazo de gracia, o ver la mora a una fecha?</span>
        <pv-button label="Modificar plan" icon="pi pi-sliders-h" @click="changing = true"/>
      </div>
      <sale-change-panel v-if="editable && !sale.isPaid && changing" :sale="sale" :currency="currency" @cancel="changing = false"
                         @applied="onApplied"/>
    </template>
  </pv-dialog>
</template>

<style scoped>
.mb {
  margin-bottom: 1rem;
}

.mt {
  margin-top: .75rem;
}

.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  margin-bottom: .75rem;
}

.summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: .75rem 1rem;
  background: var(--fi-primary-surface);
  border-radius: 12px;
  padding: 1rem 1.25rem;
  margin-bottom: 1rem;
}

.summary span {
  display: block;
  color: var(--fi-muted);
  font-size: .82rem;
}

.summary strong {
  font-size: 1.02rem;
}

.change-cta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  margin-top: 1.25rem;
  padding: .9rem 1.1rem;
  border: 1px solid var(--fi-border, #d7dde8);
  border-radius: 12px;
}

.late {
  color: var(--fi-bad);
}
</style>
