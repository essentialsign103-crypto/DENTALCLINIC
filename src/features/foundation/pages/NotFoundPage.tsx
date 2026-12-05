import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export function NotFoundPage() {
  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader>
        <CardTitle>
          <h1 className="text-lg font-semibold">Route Not Available</h1>
        </CardTitle>
        <CardDescription>
          The requested path does not exist in Phase 1 (Project Foundation).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <Link to="/">Return to Platform Overview</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
