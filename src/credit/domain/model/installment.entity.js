import {CalendarDate} from '@/shared/domain/model/calendar-date.js';

/**
 * Entity: one fortnightly installment of a sale (CUOTA) = compensatory interest + amortization.
 */
export class Installment {
    /**
     * @param {Object} props
     * @param {number|null} props.id
     * @param {number} props.saleId
     * @param {number} props.number - 1 to 8.
     * @param {string|CalendarDate} props.dueDate - Day 15 or 30 (last day).
     * @param {number} props.openingBalance
     * @param {number} props.interest - Opening balance × TEQ of the sale.
     * @param {number} props.amortization
     * @param {number} props.amount - Interest + amortization.
     * @param {number} props.closingBalance
     * @param {string} [props.status='PENDIENTE'] - PENDIENTE, PAGADA, EN_MORA or GRACIA.
     * @param {boolean} [props.grace=false] - Fortnight of total grace (amount 0, the interest is capitalized).
     * @param {number} [props.lateDays=0] - Days past the due date when it is overdue and unpaid.
     */
    constructor({id = null, saleId, number, dueDate, openingBalance, interest = 0, amortization, amount, closingBalance, status = 'PENDIENTE',
                    grace = false, lateDays = 0}) {
        this.id = id;
        this.saleId = saleId;
        this.number = number;
        this.dueDate = CalendarDate.from(dueDate);
        this.openingBalance = openingBalance;
        this.interest = interest;
        this.amortization = amortization;
        this.amount = amount;
        this.closingBalance = closingBalance;
        this.status = status;
        this.grace = grace;
        this.lateDays = lateDays;
    }

    /** @returns {boolean} */
    get isPaid() {
        return this.status === 'PAGADA';
    }

    /** @returns {boolean} Fortnight of total grace: nothing to pay. */
    get isGrace() {
        return this.grace || this.status === 'GRACIA';
    }
}
