export const customerToday = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validCustomerBirthDate(value: string, today = customerToday()) {
  return !value || (value >= '1900-01-01' && value <= today && isCalendarDate(value));
}

export function bookingBirthDateBounds(today = customerToday()) {
  const [year, month, day] = today.split('-').map(Number);
  const yearsAgo = (years: number) => {
    const targetYear = year - years;
    // Calendar subtraction keeps the month. February 29 becomes February 28
    // when the target year is not a leap year.
    const lastDay = new Date(Date.UTC(targetYear, month, 0)).getUTCDate();
    return [String(targetYear).padStart(4, '0'), String(month).padStart(2, '0'),
      String(Math.min(day, lastDay)).padStart(2, '0')].join('-');
  };
  return { minDob: yearsAgo(120), maxDob: yearsAgo(18) };
}

export function bookingBirthDateError(value: string, today = customerToday()) {
  if (!isCalendarDate(value)) return 'Enter a valid date of birth to continue.';
  const { minDob, maxDob } = bookingBirthDateBounds(today);
  if (value > maxDob) return `You must be at least 18 years old. Enter a date of birth on or before ${maxDob}.`;
  if (value < minDob) return `Enter a date of birth on or after ${minDob}.`;
  return '';
}
