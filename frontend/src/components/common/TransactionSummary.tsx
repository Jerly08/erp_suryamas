import { Box, SimpleGrid, Text, useColorModeValue } from "@chakra-ui/react";

type Metric = {
  label: string;
  value: string | number;
  tone?: "blue" | "green" | "orange";
};

export default function TransactionSummary({
  metrics,
  caption,
}: {
  metrics: Metric[];
  caption: string;
}) {
  const bg = useColorModeValue("white", "gray.800");
  const muted = useColorModeValue("gray.600", "gray.300");
  const shade = useColorModeValue("700", "200");
  return (
    <Box>
      <SimpleGrid columns={{base:1,sm:2,xl:4}} spacing={3} as="dl">
        {metrics.map(({ label, value, tone }) => (
          <Box
            key={label}
            p={4}
            borderWidth="1px"
            rounded="xl"
            minW={0}
            bg={bg}
          >
            <Text as="dt" color={muted} fontSize="sm">
              {label}
            </Text>
            <Text
              as="dd"
              mt={1}
              fontWeight="bold"
              fontSize={String(value).length > 15 ? "md" : "xl"}
              color={tone && `${tone}.${shade}`}
              overflowWrap="anywhere"
              sx={{ fontVariantNumeric: "tabular-nums" }}
            >
              {value}
            </Text>
          </Box>
        ))}
      </SimpleGrid>
      <Text fontSize="sm" mt={2} color={muted}>
        {caption}
      </Text>
    </Box>
  );
}
