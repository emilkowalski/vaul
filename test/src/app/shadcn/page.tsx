'use client';

import { useState } from 'react';
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/drawer';

const directions = ['bottom', 'top', 'left', 'right'] as const;

export default function Page() {
  const [goal, setGoal] = useState(350);
  return (
    <div className="min-h-screen bg-white p-8 flex flex-wrap gap-4 justify-center items-center">
      {directions.map((direction) => (
        <Drawer key={direction} direction={direction}>
          <DrawerTrigger asChild>
            <button data-testid={`trigger-${direction}`} className="border rounded-md px-4 py-2">
              Open {direction}
            </button>
          </DrawerTrigger>
          <DrawerContent data-testid={`content-${direction}`}>
            <div className="mx-auto w-full max-w-sm">
              <DrawerHeader>
                <DrawerTitle>Move Goal</DrawerTitle>
                <DrawerDescription>Set your daily activity goal.</DrawerDescription>
              </DrawerHeader>
              <div className="p-4 flex items-center justify-center gap-4">
                <button
                  data-testid="decrease"
                  className="border rounded-full w-8 h-8"
                  onClick={() => setGoal(goal - 10)}
                >
                  −
                </button>
                <div data-testid="goal" className="text-6xl font-bold tabular-nums">
                  {goal}
                </div>
                <button
                  data-testid="increase"
                  className="border rounded-full w-8 h-8"
                  onClick={() => setGoal(goal + 10)}
                >
                  +
                </button>
              </div>
              <DrawerFooter>
                <button className="bg-black text-white rounded-md py-2">Submit</button>
                <DrawerClose asChild>
                  <button data-testid={`close-${direction}`} className="border rounded-md py-2">
                    Cancel
                  </button>
                </DrawerClose>
              </DrawerFooter>
            </div>
          </DrawerContent>
        </Drawer>
      ))}
    </div>
  );
}
