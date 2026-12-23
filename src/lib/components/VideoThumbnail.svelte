<!-- Saved YouTube thumbnail links can expire. Try the same video's
standard covers, leaving the player's own controls if both fail. -->
<script lang="ts">
	import { youtubeVideoId } from "$lib/songs";

	let {
		videoId,
		thumbnail,
		loading = "eager"
	}: {
		videoId: string;
		thumbnail: string;
		loading?: "eager" | "lazy";
	} = $props();

	let failed = $state<string[]>([]);
	const covers = $derived.by(() => {
		if (youtubeVideoId(videoId) !== videoId) return [thumbnail];
		const base = `https://i.ytimg.com/vi/${videoId}/`;
		// Reserve full resolution for the player. Older videos may only
		// have the smaller size, which also fits the results list.
		return [
			thumbnail,
			loading === "eager" && base + "maxresdefault.jpg",
			base + "hqdefault.jpg"
		];
	});
	const src = $derived(covers.find((url) => url && !failed.includes(url)));
</script>

{#if src}
	{#key src}
		<img
			{src}
			alt=""
			{loading}
			referrerpolicy="no-referrer"
			draggable="false"
			onerror={(e) => failed.push(e.currentTarget.getAttribute("src") ?? "")}
		/>
	{/key}
{/if}

<style>
	img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
</style>
