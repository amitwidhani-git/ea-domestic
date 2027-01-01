import type { Db } from 'mongodb';

/** matchId -> when its article last changed. Matches without an article are left out, so a date is never invented. */
export async function articleDates(db: Db, matchIds: string[]): Promise<Map<string, Date>> {
  const get = (name: string) => db.collection<{ _id: string; dateModified: Date }>(name)
    .find({ _id: { $in: matchIds }, status: 'published' }, { projection: { dateModified: 1 } }).toArray();
  const [previews, reports] = await Promise.all([get('match_previews'), get('match_reports')]);
  return new Map([...previews, ...reports].map((x) => [x._id, x.dateModified]));   // a report replaces its preview's date
}
