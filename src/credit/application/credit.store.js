import {reactive} from 'vue';
import {CreditApi} from '@/credit/infrastructure/credit-api.js';
import {CreditAssembler} from '@/credit/infrastructure/credit.assembler.js';
import {saleRateError} from '@/credit/domain/model/credit-policy.js';

const creditApi = new CreditApi();
const number = value => (value === null || value === undefined ? null : Number(value));
const fraction = percent => (percent === null || percent === undefined ? null : percent / 100);

/**
 * @param {{productId: number, quantity: number, purchaseDateTime: string, paymentMode: string, installmentCount: number,
 *   graceCount: number, ratePeriod: string, ratePercent: number, simulatedDate?: string, latePeriod?: string, latePercent?: number}} c
 * @param {boolean} withLate - Include the late-interest simulation fields.
 */
const toChangeRequest = (c, withLate) => ({
    idProducto: c.productId, cantidad: c.quantity, fechaHoraCompra: c.purchaseDateTime, modalidad: c.paymentMode,
    nCuotas: c.paymentMode === 'CUOTAS' ? c.installmentCount : 1, nGracia: c.paymentMode === 'CUOTAS' ? (c.graceCount ?? 0) : 0,
    periodoTasa: c.ratePeriod, valorTasa: fraction(c.ratePercent),
    ...(withLate ? {fechaPagoSimulada: c.simulatedDate ?? null, periodoTasaMora: c.latePeriod ?? 'TEA', valorTasaMora: fraction(c.latePercent)} : {})
});

/**
 * Application service of the Credit context: sales on credit, their effective rate and their payment plans (modules 7.6, 7.7).
 *
 * @remarks
 * The backend validates the sale, assigns the payment date by cut-off, builds the French plan with the TEQ of the sale
 * and saves VENTA, CUOTA and BITACORA in one transaction.
 */
export const creditStore = reactive({
    /** @type {import('@/credit/domain/model/credit-sale.entity.js').CreditSale[]} */
    sales: [],
    loading: false,

    /**
     * @param {number} [memberId] - Only the sales of a member.
     * @returns {Promise<void>}
     */
    async load(memberId) {
        this.loading = true;
        try {
            this.sales = (await creditApi.getSales(memberId)).data.map(resource => CreditAssembler.toSale(resource));
        } finally {
            this.loading = false;
        }
    },

    /**
     * @param {number} id
     * @returns {Promise<import('@/credit/domain/model/credit-sale.entity.js').CreditSale>} The sale with its plan.
     */
    async find(id) {
        return CreditAssembler.toSale((await creditApi.getSale(id)).data);
    },

    /**
     * Simulation (POST /ventas/simulacion): errors, amounts, rate and plan, without saving.
     *
     * @param {Object} form - See CreditAssembler.toRequest.
     * @returns {Promise<Object>}
     */
    async simulate(form) {
        const r = (await creditApi.simulate(CreditAssembler.toRequest(form))).data;
        return {
            errors: r.errores ?? [], listPrice: number(r.precioLista), amount: number(r.monto), cutoffDate: r.fechaCorte, paymentDate: r.fechaPago,
            periodRate: number(r.tasaQuincenal), annualRate: number(r.teaEquivalente), installmentAmount: number(r.cuota),
            interestTotal: number(r.interesTotal), totalToPay: number(r.totalAPagar), memberDebt: number(r.deudaSocio) ?? 0,
            availableCredit: number(r.creditoDisponible), graceCount: r.nGracia ?? 0, schedule: (r.cronograma ?? []).map(row => CreditAssembler.toScheduleRow(row))
        };
    },

    /**
     * RegistrarVenta (POST /ventas).
     *
     * @param {Object} form - See CreditAssembler.toRequest.
     * @returns {Promise<import('@/credit/domain/model/credit-sale.entity.js').CreditSale>}
     */
    async register(form) {
        const sale = CreditAssembler.toSale((await creditApi.register(CreditAssembler.toRequest(form))).data);
        this.sales.push(sale);
        return sale;
    },

    /**
     * CambiarTasa (PATCH /ventas/{id}/tasa): paid installments stay; pending ones are recalculated from their balance.
     *
     * @param {number} saleId
     * @param {string} period
     * @param {number} percent - e.g. 27 for 27 %.
     * @returns {Promise<import('@/credit/domain/model/credit-sale.entity.js').CreditSale>}
     */
    async changeRate(saleId, period, percent) {
        return this._changeRate(saleId, period, percent);
    },

    /**
     * Simulation of a change to a registered sale (POST /ventas/{id}/simulacion): the current sale, the new one, its full plan
     * (paid installments included) and the late interest of each row at the simulated payment date. Nothing is saved.
     *
     * @param {number} saleId
     * @param {Object} change - See toChangeRequest.
     * @returns {Promise<Object>}
     */
    async simulateChange(saleId, change) {
        const r = (await creditApi.simulateChange(saleId, toChangeRequest(change, true))).data;
        const n = r.nuevo ?? {};
        return {
            errors: r.errores ?? [], fullChange: r.cambioCompleto, paidCount: r.cuotasPagadas ?? 0,
            current: {
                amount: number(r.actual.monto), paymentMode: r.actual.modalidad, installmentCount: r.actual.nCuotas, graceCount: r.actual.nGracia,
                ratePeriod: r.actual.periodoTasa, rateValue: number(r.actual.valorTasa), installmentAmount: number(r.actual.cuota),
                interestTotal: number(r.actual.interesTotal), totalToPay: number(r.actual.totalAPagar)
            },
            next: {
                amount: number(n.monto), listPrice: number(n.precioLista), paymentMode: n.modalidad, installmentCount: n.nCuotas,
                graceCount: n.nGracia ?? 0, ratePeriod: n.periodoTasa, rateValue: number(n.valorTasa), periodRate: number(n.tasaQuincenal),
                annualRate: number(n.teaEquivalente), installmentAmount: number(n.cuota), interestTotal: number(n.interesTotal),
                totalToPay: number(n.totalAPagar), paymentDate: n.fechaPago, availableCredit: number(n.creditoDisponible)
            },
            rows: (r.cronograma ?? []).map(row => ({
                number: row.numero, dueDate: row.fechaVencimiento, openingBalance: number(row.saldoInicial), interest: number(row.interes),
                amortization: number(row.amortizacion), amount: number(row.montoCuota), closingBalance: number(row.saldoFinal),
                grace: row.gracia, paid: row.pagada, status: row.estado, lateDays: row.diasAtraso ?? 0, lateInterest: number(row.mora) ?? 0,
                totalWithLate: number(row.totalConMora)
            })),
            simulatedDate: r.fechaPagoSimulada, lateRateError: r.errorTasaMora, dailyLateRate: number(r.tasaMoraDiaria),
            lateTotal: number(r.moraTotal) ?? 0, dueAtDate: number(r.exigibleALaFecha) ?? 0
        };
    },

    /**
     * ModificarVenta (PUT /ventas/{id}): applies the simulated change.
     *
     * @param {number} saleId
     * @param {Object} change - See toChangeRequest.
     * @returns {Promise<import('@/credit/domain/model/credit-sale.entity.js').CreditSale>}
     */
    async modify(saleId, change) {
        const sale = CreditAssembler.toSale((await creditApi.modify(saleId, toChangeRequest(change, false))).data);
        const index = this.sales.findIndex(item => item.id === sale.id);
        if (index >= 0) this.sales.splice(index, 1, sale);
        return sale;
    },

    async _changeRate(saleId, period, percent) {
        const value = percent === null || percent === undefined ? null : percent / 100;
        const error = saleRateError(period, value);
        if (error) throw error;
        const sale = CreditAssembler.toSale((await creditApi.changeRate(saleId, {periodoTasa: period, valorTasa: value})).data);
        const index = this.sales.findIndex(item => item.id === sale.id);
        if (index >= 0) this.sales.splice(index, 1, sale);
        return sale;
    }
});
