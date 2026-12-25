// Flowko U32c: a phone number as people read it. A file of its own, so the public pages get it without the desk.
const SI_MOBILE = /^\+386(3[01]|4[01]|51|6[4589]|7[01])(\d{3})(\d{3})$/;
const SI_LANDLINE = /^\+386([1-57])(\d{3})(\d{2})(\d{2})$/;

/** A stored Slovenian number the way it is dialled at home ("041 123 456"); any other number stays as stored. */
export function printPhone(phone: string): string {
  return phone.replace(SI_MOBILE, "0$1 $2 $3").replace(SI_LANDLINE, "0$1 $2 $3 $4");
}
