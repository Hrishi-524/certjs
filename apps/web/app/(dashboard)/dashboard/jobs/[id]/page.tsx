import JobPage from '@/components/jobs/id-page/job-page';
async function page({ params }: { params: Promise<{ id: string }> }) {
    const resolvedParams = await params;
    return (
        <main className="mx-auto w-full max-w-[112rem] px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
            <JobPage jobId={resolvedParams.id} />
        </main>
    )
}

export default page