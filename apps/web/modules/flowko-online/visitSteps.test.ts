// Flowko U41: the way of a booking through its four steps, without a screen: what each choice opens, where a visitor can
// go, and what stays when the services change.
import type { OnlineService } from "@calcom/lib/flowkoBusiness/online";
import { describe, expect, it } from "vitest";
import {
  chosenServices,
  fitTo,
  moveTo,
  pickDay,
  pickTime,
  pickWorker,
  START,
  toggleService,
  type VisitState,
  withoutTime,
  withoutWorker,
} from "./visitSteps";

const service = (id: number, workerIds: number[]): OnlineService => ({
  id,
  name: `Storitev ${id}`,
  category: null,
  minutes: 30,
  priceCents: null,
  workerIds,
});
// Maja 1, Petra 2, Nejc 3
const CUT = 10;
const COLOR = 11;
const NAILS = 12;
const BEARD = 13;
const SERVICES = [service(CUT, [1, 2, 3]), service(COLOR, [1, 2]), service(NAILS, [2]), service(BEARD, [3])];
const DAY = "2027-01-19";
const NINE = "2027-01-19T08:00:00.000Z";

const toggle = (state: VisitState, id: number) => toggleService(state, SERVICES, id);
const at = (worker: number | "anyone"): VisitState =>
  pickTime(pickWorker(moveTo(toggle(START, CUT), "worker"), worker), DAY, NINE);

describe("the steps of a booking (U41)", () => {
  it("each choice opens the next step", () => {
    const services = toggle(START, CUT);
    expect(services).toMatchObject({ step: "services", serviceIds: [CUT] });
    const worker = moveTo(services, "worker");
    expect(worker.step).toBe("worker");
    const time = pickWorker(worker, 1);
    expect(time).toMatchObject({ step: "time", worker: 1, date: null, start: null });
    const day = pickDay(time, DAY);
    expect(day).toMatchObject({ step: "time", date: DAY, start: null });
    expect(pickTime(day, DAY, NINE)).toMatchObject({ step: "details", date: DAY, start: NINE });
  });

  it("nobody gets ahead of the choices", () => {
    expect(moveTo(START, "details").step).toBe("services");
    expect(moveTo(toggle(START, CUT), "details").step).toBe("worker");
    expect(moveTo(pickWorker(moveTo(toggle(START, CUT), "worker"), "anyone"), "details").step).toBe("time");
  });

  it("back and forward keep every choice", () => {
    const details = at(1);
    for (const step of ["time", "worker", "services"] as const) {
      const back = moveTo(details, step);
      expect(back).toEqual({ ...details, step });
      expect(moveTo(back, "details")).toEqual(details);
    }
  });

  it("the same person again keeps the day and the time, another one starts afresh", () => {
    const back = moveTo(at(1), "worker");
    expect(pickWorker(back, 1)).toMatchObject({ step: "time", date: DAY, start: NINE });
    expect(pickWorker(back, 2)).toMatchObject({ step: "time", worker: 2, date: null, start: null });
    expect(pickWorker(back, "anyone")).toMatchObject({ worker: "anyone", date: null, start: null });
  });

  it("another day drops the time, the same one does not", () => {
    const back = moveTo(at(1), "time");
    expect(pickDay(back, DAY)).toMatchObject({ date: DAY, start: NINE });
    const other = pickDay(back, "2027-01-20");
    expect(other).toMatchObject({ date: "2027-01-20", start: null });
    expect(moveTo(other, "details").step).toBe("time");
  });

  it("other services keep the person who does them all, and the time until it is looked up again", () => {
    const changed = toggle(moveTo(at(1), "services"), COLOR);
    expect(changed).toMatchObject({ serviceIds: [CUT, COLOR], worker: 1, date: DAY, start: NINE });
    // the length is another one: the way goes over „Čas“ again
    expect(moveTo(changed, "details").step).toBe("time");
    expect(pickTime(moveTo(changed, "time"), DAY, NINE).step).toBe("details");
  });

  it("a person who does not do them all goes, with the time", () => {
    const changed = toggle(moveTo(at(1), "services"), NAILS);
    expect(changed).toMatchObject({ worker: null, date: null, start: null });
    expect(moveTo(changed, "details").step).toBe("worker");
  });

  it("„Kdorkoli“ stays only while more than one person does them all", () => {
    expect(toggle(moveTo(at("anyone"), "services"), COLOR)).toMatchObject({ worker: "anyone", start: NINE });
    expect(toggle(moveTo(at("anyone"), "services"), BEARD)).toMatchObject({ worker: null, start: null });
  });

  it("without a service nothing is left to keep", () => {
    expect(toggle(moveTo(at(1), "services"), CUT)).toEqual(START);
  });

  it("a person who is not offered any more goes, the services stay", () => {
    expect(withoutWorker(at(1))).toMatchObject({
      step: "worker",
      serviceIds: [CUT],
      worker: null,
      start: null,
    });
  });

  it("a time that was taken goes, the day and the person stay; one chosen meanwhile is kept", () => {
    expect(withoutTime(at(1), NINE)).toMatchObject({ step: "time", worker: 1, date: DAY, start: null });
    const other = pickTime(at(1), DAY, "2027-01-19T09:00:00.000Z");
    expect(withoutTime(other, NINE)).toBe(other);
  });

  it("services that left the salon's list, or that nobody does together any more, leave the choice", () => {
    expect(chosenServices(SERVICES, [COLOR, CUT])).toEqual([CUT, COLOR]);
    expect(chosenServices(SERVICES.slice(1), [CUT, COLOR])).toEqual([COLOR]);
    expect(chosenServices([service(CUT, [1]), service(COLOR, [2])], [CUT, COLOR])).toEqual([CUT]);
    expect(toggleService(at(1), [service(COLOR, [1, 2])], COLOR).serviceIds).toEqual([COLOR]);
    const both = pickTime(toggle(at(1), COLOR), DAY, NINE);
    expect(fitTo(both, SERVICES)).toBe(both);
    expect(fitTo(both, SERVICES.slice(1))).toMatchObject({ serviceIds: [COLOR], worker: 1, settled: false });
    expect(fitTo(both, [service(NAILS, [2])])).toMatchObject({ serviceIds: [], worker: null, start: null });
  });
});
