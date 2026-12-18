// Server-side Tavus API for Next.js (App Router).
// Reads TAVUS_API_KEY from server environment — never exposed to the client.
// Get an API key: https://platform.tavus.io/api-keys

const TAVUS_API_BASE = 'https://tavusapi.com/v2';

type CreateBody = {
	action: 'create';
	// Forwarded to POST /v2/conversations. See the create-conversation API
	// reference for the full field list:
	// https://docs.tavus.io/api-reference/conversations/create-conversation
	// `policy` is surfaced because it is a compliance flag — see the note below.
	params?: Record<string, unknown> & { policy?: 'eu' };
};
type EndBody = { action: 'end'; conversationId: string };
type TestBody = { action: 'test' };
type Body = CreateBody | EndBody | TestBody;

export async function POST(request: Request) {
	const apiKey = process.env.TAVUS_API_KEY;
	if (!apiKey) {
		return Response.json(
			{ error: 'TAVUS_API_KEY is not set in the server environment.' },
			{ status: 500 }
		);
	}

	const body = (await request.json()) as Body;

	if (body.action === 'test') {
		// Read-only call: verifies the API key without starting a conversation.
		const res = await fetch(`${TAVUS_API_BASE}/conversations?limit=1`, {
			headers: { 'x-api-key': apiKey },
		});
		return Response.json(
			{
				ok: res.ok,
				status: res.status,
				palIdConfigured: Boolean(process.env.TAVUS_PAL_ID),
				error: res.ok ? undefined : await res.text(),
			},
			{ status: res.ok ? 200 : 502 }
		);
	}

	if (body.action === 'create') {
		// To force EU AI Act behavior for every conversation, set `policy: 'eu'`
		// here rather than relying on the caller — params come from the browser,
		// so a client can drop or alter them. Tavus does not geolocate callers,
		// so deciding when the policy applies is yours either way.
		// https://docs.tavus.io/sections/onboarding-guide/eu-ai-act
		// pal_id defaults to the server-side TAVUS_PAL_ID so the client never
		// needs to know it; an explicit pal_id in params still wins.
		const palId = process.env.TAVUS_PAL_ID;
		const clientParams = body.params ?? {};
		// Server-enforced limits so testing can't burn minutes: Tavus itself ends
		// the room after max_call_duration seconds, even if the tab is closed.
		// These come last so the browser cannot raise them.
		const maxCallSeconds = Number(process.env.TAVUS_MAX_CALL_SECONDS) || 60;
		const params = {
			...(palId ? { pal_id: palId } : {}),
			...clientParams,
			properties: {
				...(clientParams.properties as Record<string, unknown> | undefined),
				max_call_duration: maxCallSeconds,
				participant_left_timeout: 5,
				participant_absent_timeout: 30,
			},
		};
		const res = await fetch(`${TAVUS_API_BASE}/conversations`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
			body: JSON.stringify(params),
		});
		if (!res.ok) {
			return Response.json(
				{ error: `Tavus create failed: ${res.status} ${await res.text()}` },
				{ status: res.status }
			);
		}
		return Response.json(await res.json());
	}

	if (body.action === 'end') {
		const res = await fetch(`${TAVUS_API_BASE}/conversations/${body.conversationId}/end`, {
			method: 'POST',
			headers: { 'x-api-key': apiKey },
		});
		if (!res.ok) {
			return Response.json(
				{ error: `Tavus end failed: ${res.status} ${await res.text()}` },
				{ status: res.status }
			);
		}
		return new Response(null, { status: 204 });
	}

	return Response.json({ error: 'Unknown action' }, { status: 400 });
}
