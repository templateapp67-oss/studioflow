interface BookingNamespace {idFromName(name:string):unknown;get(id:unknown):{fetch(request:Request):Promise<Response>}}
export class BookingVoiceSession {constructor(state:unknown);fetch(request:Request):Promise<Response>;alarm():Promise<void>}
export function bookingVoiceProvider(value?:string):string;
export function isBookingVoicePage(request:Request):boolean;
export function allowBookingVoiceFrame(result:Response):Response;
export function bookingVoiceApi(request:Request,namespace:BookingNamespace|undefined,provider:string):Promise<Response|null>;

