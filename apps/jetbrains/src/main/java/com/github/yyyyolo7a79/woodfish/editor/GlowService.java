package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.WoodfishPluginDisposable;
import com.intellij.openapi.diagnostic.*;
import com.intellij.openapi.util.Disposer;
import com.intellij.util.concurrency.AppExecutorUtil;

import java.lang.ref.WeakReference;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** Application-wide off-EDT glow rasterizer service with deduplication and bounded LRU cache. */
final class GlowService {
    private static final Logger LOG = Logger.getInstance(GlowService.class);
    private static final Object LOCK = new Object();
    private static GlowService instance;

    interface Client {
        boolean wants(GlowSpec spec);
        void glowReady(GlowSpec spec);
    }

    private static final class Job {
        final GlowSpec spec;
        final List<WeakReference<Client>> clients = new ArrayList<>(2);
        boolean submitted, done;
        Job(GlowSpec spec) { this.spec = spec; }
    }

    private final GlowCache cache = new GlowCache(budget());
    private final ExecutorService executor = AppExecutorUtil.createBoundedApplicationPoolExecutor(
            "Woodfish Glow", Math.max(1, Math.min(2, Runtime.getRuntime().availableProcessors() / 2)));
    private final ConcurrentHashMap<GlowSpec, Job> jobs = new ConcurrentHashMap<>();
    private final AtomicBoolean failureLogged = new AtomicBoolean();
    private volatile boolean shutDown;

    private GlowService() {}

    static GlowService getInstance() {
        synchronized (LOCK) {
            if (instance == null) {
                var service = new GlowService();
                try { Disposer.register(WoodfishPluginDisposable.getInstance(), service::shutdown); }
                catch (Throwable t) { LOG.debug("woodfish: 发光服务未能绑定插件生命周期", t); }
                instance = service;
            }
            return instance;
        }
    }

    GlowImage lookup(GlowSpec spec) { return cache.get(spec); }
    void clearCache() { cache.clear(); }

    void request(GlowSpec spec, Client client) {
        if (shutDown) return;
        Job job = jobs.computeIfAbsent(spec, Job::new);
        boolean submit;
        synchronized (job) {
            if (job.done) {
                client.glowReady(spec);
                return;
            }
            job.clients.add(new WeakReference<>(client));
            submit = !job.submitted;
            job.submitted = true;
        }
        if (submit) {
            try { executor.execute(() -> run(job)); }
            catch (RejectedExecutionException e) { jobs.remove(spec, job); }
        }
    }

    private void run(Job job) {
        boolean produced = false;
        try {
            if (!shutDown && anyWants(job)) {
                GlowImage image;
                try {
                    image = GlowRasterizer.rasterize(job.spec);
                } catch (Throwable t) {
                    if (t instanceof ControlFlowException) return;
                    if (failureLogged.compareAndSet(false, true)) LOG.warn("woodfish: 发光栅格化失败，该行将不显示发光（之后的失败不再记录）", t);
                    image = GlowImage.NONE;
                }
                cache.put(job.spec, image);
                produced = true;
            }
        } finally { finish(job, produced); }
    }

    private void finish(Job job, boolean produced) {
        List<Client> clients = new ArrayList<>(job.clients.size());
        synchronized (job) {
            job.done = true;
            for (WeakReference<Client> ref : job.clients) {
                Client c = ref.get();
                if (c != null) clients.add(c);
            }
            job.clients.clear();
        }
        jobs.remove(job.spec, job);
        if (shutDown) return;
        for (Client c : clients) {
            if (produced) c.glowReady(job.spec);
            else if (c.wants(job.spec)) request(job.spec, c);
        }
    }

    private static boolean anyWants(Job job) {
        synchronized (job) {
            for (WeakReference<Client> ref : job.clients) {
                Client c = ref.get();
                if (c != null && c.wants(job.spec)) return true;
            }
            return false;
        }
    }

    private void shutdown() {
        shutDown = true;
        executor.shutdownNow();
        jobs.clear();
        cache.clear();
        synchronized (LOCK) { if (instance == this) instance = null; }
    }

    private static long budget() {
        long mb = 1024L * 1024L;
        return Math.max(8 * mb, Math.min(48 * mb, Runtime.getRuntime().maxMemory() / 32));
    }
}
