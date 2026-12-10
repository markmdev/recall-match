// Who may see the hospital's units (their wards, serials, owners and requests), its records and its Assets listings:
// Jira admins. Seeing a service space in Jira isn't the same as being clinical staff, and a portal customer can hold
// that permission too, so it isn't used as a stand-in. The app's pages, the Rovo agent's actions and the MCP tools all
// ask this, as the person asking. Try to catch it out, which needs no list, is open to everyone.
import { rest } from "./http.js";

/** client: asUser(). True for a Jira admin. False for anyone else, or when Jira can't say. */
export async function isAdmin(client) {
  try {
    const { permissions } = await rest(client, "GET", "/rest/api/3/mypermissions?permissions=ADMINISTER");
    return Boolean(permissions.ADMINISTER?.havePermission);
  } catch (error) {
    console.error("couldn't tell whether the person is a Jira admin", String(error.message ?? error).slice(0, 200));
    return false;
  }
}

export const NOT_YOURS = "Recall Match shows the hospital's units, results and records only to Jira admins. Try to catch it out is open to everyone.";
