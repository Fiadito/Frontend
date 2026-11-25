<script setup>
import {computed, onMounted, reactive, ref, watch} from 'vue';
import {catalogStore} from '@/catalog/application/catalog.store.js';
import {membershipStore} from '@/membership/application/membership.store.js';
import {creditStore} from '@/credit/application/credit.store.js';
import {allowsMode, SaleMode} from '@/catalog/domain/model/sale-mode.js';
import {CreditPolicy} from '@/credit/domain/model/credit-policy.js';
import {systemClock} from '@/shared/domain/model/system-clock.js';
import {useFormatting} from '@/shared/presentation/composables/use-formatting.js';
import FieldHelp from '@/shared/presentation/components/field-help.vue';
import RateField from '@/shared/presentation/components/rate-field.vue';
import ScheduleTable from '@/credit/presentation/components/schedule-table.vue';

/**
 * Modificar plan: changes everything of a registered sale after simulating it (POST /ventas/{id}/simulacion, PUT /ventas/{id}).
 * - Without payments: product and quantity (capital), purchase date, payment mode, installments, total grace and rate.
 * - With paid installments: only the rate and the number of installments; the paid ones do not change.
 * It also simulates the late interest of every row at a chosen payment date and late rate (only to see it: the real late rate
 * is entered in Registrar pago).
 */
const props = defineProps({
  sale: {type: Object, required: true},
  currency: {type: String, default: 'PEN'}
});
const emit = defineEmits(['applied', 'cancel']);
const {formatMoney, formatDate, formatRate} = useFormatting();

const toLocalText = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
const fromLocalText = text => new Date(Number(text.slice(0, 4)), Number(text.slice(5, 7)) - 1, Number(text.slice(8, 10)), Number(text.slice(11, 13)), Number(text.slice(14, 16)));
const toIsoDate = date => toLocalText(date).slice(0, 10);

const initial = () => ({
  productId: props.sale.productId,
  quantity: props.sale.quantity,
  purchaseDate: fromLocalText(props.sale.purchaseDateTime),
  paymentMode: props.sale.paymentMode,
  installmentCount: props.sale.isInInstallments ? props.sale.installmentCount : 4,
  graceCount: props.sale.graceCount ?? 0,
  ratePeriod: props.sale.ratePeriod,
  ratePercent: Number((props.sale.rateValue * 100).toFixed(7)),
  simulatedDate: fromLocalText(`${systemClock.today().toIsoString()}T00:00`),
  latePeriod: 'TEA',
  latePercent: CreditPolicy.DEFAULT_LATE_RATE * 100
});
const form = reactive(initial());
const result = ref(null);
const simulating = ref(false);
const saving = ref(false);
const confirming = ref(false);
const error = ref('');

const paidCount = computed(() => props.sale.installments.filter(i => i.isPaid).length);
const locked = computed(() => paidCount.value > 0);
const member = computed(() => membershipStore.findById(props.sale.memberId) ?? null);
const maxInstallments = computed(() => Math.min(member.value?.maxInstallments ?? CreditPolicy.MAX_INSTALLMENTS, CreditPolicy.MAX_INSTALLMENTS));
const minInstallments = computed(() => {
  const kept = props.sale.installments.filter(i => i.isPaid || (locked.value && i.isGrace)).map(i => i.number);
  return kept.length ? Math.max(...kept) + 1 : 1;
});
const maxGrace = computed(() => Math.max(0, Math.min(CreditPolicy.MAX_GRACE_PERIODS, (form.installmentCount ?? 1) - 1)));
const products = computed(() => catalogStore.products.filter(p => p.isActive || p.id === props.sale.productId)
    .sort((a, b) => Number(b.isCombo) - Number(a.isCombo))
    .map(p => ({id: p.id, displayName: p.displayName, listPrice: p.listPrice})));
const product = computed(() => catalogStore.findById(form.productId) ?? null);
const capital = computed(() => (product.value ? product.value.listPrice * (form.quantity ?? 0) : null));
const modeOptions = computed(() => [
  {label: 'Pago único', value: SaleMode.SINGLE_PAYMENT, disabled: locked.value || (product.value ? !allowsMode(product.value.saleMode, SaleMode.SINGLE_PAYMENT) : false)},
  {label: 'Cuotas quincenales', value: SaleMode.INSTALLMENTS, disabled: locked.value || (product.value ? !allowsMode(product.value.saleMode, SaleMode.INSTALLMENTS) : false)}
]);
const inInstallments = computed(() => form.paymentMode === SaleMode.INSTALLMENTS);

watch(maxGrace, value => {
  if ((form.graceCount ?? 0) > value) form.graceCount = value;
});

const change = computed(() => ({
  productId: form.productId, quantity: form.quantity, purchaseDateTime: form.purchaseDate ? toLocalText(form.purchaseDate) : null,
  paymentMode: form.paymentMode, installmentCount: form.installmentCount, graceCount: inInstallments.value ? (form.graceCount ?? 0) : 0,
  ratePeriod: form.ratePeriod, ratePercent: form.ratePercent,
  simulatedDate: form.simulatedDate ? toIsoDate(form.simulatedDate) : null, latePeriod: form.latePeriod, latePercent: form.latePercent
}));

/** True when something of the sale itself changes (the late-interest simulation alone does not count). */
const hasChanges = computed(() => {
  const s = props.sale;
  const c = change.value;
  return c.productId !== s.productId || c.quantity !== s.quantity || c.purchaseDateTime !== s.purchaseDateTime
      || c.paymentMode !== s.paymentMode || (inInstallments.value && c.installmentCount !== s.installmentCount)
      || c.graceCount !== (s.graceCount ?? 0) || c.ratePeriod !== s.ratePeriod
      || Math.abs((c.ratePercent ?? 0) - s.rateValue * 100) > 1e-9;
});

let timer = null;
let sequence = 0;
const simulate = () => {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const current = ++sequence;
    simulating.value = true;
    try {
      const value = await creditStore.simulateChange(props.sale.id, change.value);
      if (current === sequence) {
        result.value = value;
        error.value = '';
      }
    } catch (message) {
      if (current === sequence) error.value = String(message);
    } finally {
      if (current === sequence) simulating.value = false;
    }
  }, 300);
};
watch(change, () => {
  confirming.value = false;
  simulate();
}, {deep: true});

onMounted(async () => {
  await Promise.all([catalogStore.products.length ? null : catalogStore.load(), membershipStore.members.length ? null : membershipStore.load()]);
  simulate();
});

const canApply = computed(() => hasChanges.value && result.value && result.value.errors.length === 0 && !simulating.value);
const reset = () => Object.assign(form, initial());

const apply = async () => {
  if (!canApply.value || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    const sale = await creditStore.modify(props.sale.id, change.value);
    confirming.value = false;
    emit('applied', sale);
  } catch (message) {
    error.value = String(message);
  } finally {
    saving.value = false;
  }
};

const diff = (a, b) => (a !== null && b !== null && a !== undefined && b !== undefined ? b - a : null);
const comparison = computed(() => {
  if (!result.value) return [];
  const c = result.value.current;
  const n = result.value.next;
  const plan = (mode, count, grace) => (mode === 'CUOTAS' ? `${count} cuotas${grace ? ` (${grace} de gracia)` : ''}` : 'Pago único');
  return [
    {label: 'Capital', now: formatMoney(c.amount, props.currency), next: formatMoney(n.amount, props.currency), delta: diff(c.amount, n.amount)},
    {label: 'Plan', now: plan(c.paymentMode, c.installmentCount, c.graceCount), next: n.paymentMode ? plan(n.paymentMode, n.installmentCount, n.graceCount) : '—'},
    {label: 'Tasa', now: `${c.ratePeriod} ${formatRate(c.rateValue)}`, next: n.ratePeriod && n.rateValue !== null ? `${n.ratePeriod} ${formatRate(n.rateValue)}` : '—'},
    {label: c.paymentMode === 'CUOTAS' ? 'Cuota' : 'Pago único', now: formatMoney(c.installmentAmount, props.currency),
      next: n.installmentAmount === null ? '—' : formatMoney(n.installmentAmount, props.currency), delta: diff(c.installmentAmount, n.installmentAmount)},
    {label: 'Interés total', now: formatMoney(c.interestTotal, props.currency),
      next: n.interestTotal === null ? '—' : formatMoney(n.interestTotal, props.currency), delta: diff(c.interestTotal, n.interestTotal)},
    {label: 'Total a pagar', now: formatMoney(c.totalToPay, props.currency),
      next: n.totalToPay === null ? '—' : formatMoney(n.totalToPay, props.currency), delta: diff(c.totalToPay, n.totalToPay)}
  ];
});
</script>

<template>
  <section class="fi-section change">
    <div class="change__header">
      <div>
        <h3 class="fi-section__title">Modificar plan de pagos</h3>
        <p class="fi-muted">
          Cambia los datos y revisa la simulación antes de aplicarla. Nada se guarda hasta que confirmes.
          <template v-if="locked"> Ya hay {{ paidCount }} cuota(s) pagada(s): solo se pueden cambiar la tasa y el número de cuotas; las pagadas no cambian.</template>
        </p>
      </div>
      <pv-button label="Deshacer cambios" icon="pi pi-undo" size="small" text severity="secondary" :disabled="!hasChanges" @click="reset"/>
    </div>

    <div class="fi-grid fi-grid--3 fields">
      <div class="fi-field span-2">
        <label for="chg-product">Producto o combo <field-help text="Junto con la cantidad define el capital (precio de lista × cantidad), entre S/ 400 y S/ 1,000 y dentro del límite del socio."/></label>
        <pv-select input-id="chg-product" v-model="form.productId" :options="products" option-label="displayName" option-value="id" filter
                   :disabled="locked"/>
      </div>
      <div class="fi-field">
        <label for="chg-quantity">Cantidad</label>
        <pv-input-number input-id="chg-quantity" v-model="form.quantity" show-buttons :min="1" :disabled="locked"/>
        <small class="fi-hint">Capital: {{ capital === null ? '—' : formatMoney(capital, currency) }}</small>
      </div>
      <div class="fi-field">
        <label for="chg-date">Fecha y hora de compra <field-help text="Define el corte y las fechas de pago (15 y 30)."/></label>
        <pv-date-picker input-id="chg-date" v-model="form.purchaseDate" show-time hour-format="24" date-format="dd/mm/yy" show-icon
                        :disabled="locked"/>
      </div>
      <div class="fi-field span-2">
        <label>Modalidad</label>
        <pv-select-button v-model="form.paymentMode" :options="modeOptions" option-label="label" option-value="value" option-disabled="disabled"
                          :allow-empty="false"/>
      </div>
      <div v-if="inInstallments" class="fi-field">
        <label for="chg-count">Número de cuotas</label>
        <pv-input-number input-id="chg-count" v-model="form.installmentCount" show-buttons :min="minInstallments" :max="maxInstallments"/>
        <small class="fi-hint">De {{ minInstallments }} a {{ maxInstallments }}</small>
      </div>
      <div v-if="inInstallments" class="fi-field">
        <label for="chg-grace">Plazo de gracia total (quincenas) <field-help text="Quincenas al inicio sin pagar; su interés se suma al saldo. De 0 a 2, dentro de las cuotas."/></label>
        <pv-input-number input-id="chg-grace" v-model="form.graceCount" show-buttons :min="0" :max="maxGrace" :disabled="locked || maxGrace === 0"/>
      </div>
    </div>

    <rate-field id-prefix="chg-rate" v-model:period="form.ratePeriod" v-model:percent="form.ratePercent" label="Tasa efectiva de la venta"
                help="Su TEA equivalente debe estar entre 15 % y 27 %." hint="TEA equivalente entre 15 % y 27 %."/>

    <div class="late-box">
      <h4><i class="pi pi-exclamation-circle" aria-hidden="true"></i> Simular la mora a una fecha de pago</h4>
      <p class="fi-muted">Solo para ver cuánto se pagaría con mora en esa fecha. La tasa moratoria real se coloca en Registrar pago, cuando la cuota está vencida.</p>
      <div class="fi-grid fi-grid--3">
        <div class="fi-field">
          <label for="chg-late-date">Fecha de pago supuesta</label>
          <pv-date-picker input-id="chg-late-date" v-model="form.simulatedDate" date-format="dd/mm/yy" show-icon/>
        </div>
        <div class="span-2">
          <rate-field id-prefix="chg-late" v-model:period="form.latePeriod" v-model:percent="form.latePercent" label="Tasa moratoria"
                      help="Su TEA equivalente debe ser de al menos 40 % (60 % por defecto)."/>
        </div>
      </div>
      <pv-message v-if="result?.lateRateError" severity="warn" :closable="false">{{ result.lateRateError }}</pv-message>
      <div v-else-if="result && result.errors.length === 0" class="late-summary">
        <span>Al {{ formatDate(result.simulatedDate) }}:</span>
        <strong>mora {{ formatMoney(result.lateTotal, currency) }}</strong>
        <span>· exigible a esa fecha (cuotas vencidas + mora) <strong>{{ formatMoney(result.dueAtDate, currency) }}</strong></span>
        <span v-if="result.dailyLateRate !== null" class="fi-soft">· TED {{ formatRate(result.dailyLateRate) }}</span>
      </div>
    </div>

    <pv-message v-if="error" severity="error" :closable="false" role="alert" class="mt">{{ error }}</pv-message>
    <pv-message v-for="message in result?.errors ?? []" :key="message" severity="warn" :closable="false" class="mt">{{ message }}</pv-message>

    <template v-if="result">
      <h4 class="sub">Simulación: actual → nuevo <i v-if="simulating" class="pi pi-spin pi-spinner" aria-label="Simulando"></i></h4>
      <div class="compare">
        <div v-for="item in comparison" :key="item.label" class="compare__item">
          <span>{{ item.label }}</span>
          <div><span class="fi-soft">{{ item.now }}</span> <i class="pi pi-arrow-right" aria-hidden="true"></i> <strong>{{ item.next }}</strong></div>
          <small v-if="item.delta" :class="item.delta > 0 ? 'up' : 'down'">{{ item.delta > 0 ? '+' : '−' }}{{ formatMoney(Math.abs(item.delta), currency) }}</small>
        </div>
      </div>
      <schedule-table v-if="result.rows.length" :rows="result.rows" :currency="currency" show-status show-late/>
    </template>

    <div class="actions">
      <pv-button label="Cerrar" text severity="secondary" @click="emit('cancel')"/>
      <template v-if="!confirming">
        <pv-button label="Aplicar cambios" icon="pi pi-check" :disabled="!canApply" @click="confirming = true"/>
      </template>
      <template v-else>
        <span class="confirm-text">¿Aplicar estos cambios a la venta?</span>
        <pv-button label="No" text severity="secondary" @click="confirming = false"/>
        <pv-button label="Sí, aplicar" icon="pi pi-check" severity="success" :loading="saving" @click="apply"/>
      </template>
    </div>
  </section>
</template>

<style scoped>
.change {
  margin-top: 1.25rem;
}

.change__header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
}

.change__header > div {
  flex: 1;
}

.fields {
  margin: .75rem 0;
}

.span-2 {
  grid-column: span 2;
}

.late-box {
  margin-top: 1rem;
  padding: 1rem 1.25rem;
  border: 1px dashed var(--fi-border, #d7dde8);
  border-radius: 12px;
}

.late-box h4 {
  margin: 0 0 .25rem;
  display: flex;
  gap: .4rem;
  align-items: center;
}

.late-summary {
  display: flex;
  flex-wrap: wrap;
  gap: .4rem;
  align-items: baseline;
  margin-top: .5rem;
}

.late-summary strong {
  color: var(--fi-bad);
}

.sub {
  margin: 1.25rem 0 .5rem;
}

.compare {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: .75rem;
  background: var(--fi-primary-surface);
  border-radius: 12px;
  padding: 1rem 1.25rem;
  margin-bottom: 1rem;
}

.compare__item > span {
  display: block;
  color: var(--fi-muted);
  font-size: .82rem;
}

.compare__item .pi-arrow-right {
  font-size: .7rem;
  color: var(--fi-soft);
}

.up {
  color: var(--fi-bad);
}

.down {
  color: var(--fi-good, #15803d);
}

.mt {
  margin-top: .75rem;
}

.actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: .5rem;
  margin-top: 1rem;
}

.confirm-text {
  font-weight: 600;
}

@media (max-width: 760px) {
  .span-2 {
    grid-column: auto;
  }
}
</style>
